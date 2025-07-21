import { Ledger } from '@daml/ledger';
import { Party } from '@daml/types';
import { config } from '../config';
import { logger } from '../logger';

export interface LedgerConnection {
  client: Ledger;
  party: Party;
}

export interface PartyDetails {
  identifier: string;
  displayName?: string;
  isLocal?: boolean;
}

export interface DamlClientOptions {
  party: Party;
  useTls?: boolean;
  timeout?: number;
}

/**
 * Shared Daml Client providing common ledger functionality
 * Used by both LiquidityProvider service and SwapRequestCreator
 */
export class DamlClient {
  private connection: LedgerConnection | null = null;
  private party: Party;
  private options: DamlClientOptions;

  constructor(party: Party, options: Partial<DamlClientOptions> = {}) {
    this.party = party;
    this.options = {
      party,
      useTls: options.useTls ?? config.ledger.useTls,
      timeout: options.timeout ?? 5000,
      ...options
    };
  }

  /**
   * Connect to the Daml HTTP JSON API
   */
  async connect(): Promise<LedgerConnection> {
    try {
      const ledgerUrl = this.buildLedgerUrl();

      logger.info('Connecting to Daml HTTP JSON API', { 
        url: ledgerUrl, 
        party: this.party 
      });

      const token = this.createDevelopmentToken(this.party);

      const client = new Ledger({
        token,
        httpBaseUrl: ledgerUrl,
        wsBaseUrl: ledgerUrl.replace(/^http/, 'ws'),
      });

      this.connection = { client, party: this.party };

      logger.info('Successfully connected to Daml HTTP JSON API', { 
        party: this.party 
      });

      return this.connection;
    } catch (error) {
      logger.error('Failed to connect to Daml HTTP JSON API', { 
        error: error instanceof Error ? error.message : 'Unknown error',
        party: this.party
      });
      throw error;
    }
  }

  /**
   * Get current connection (throws if not connected)
   */
  getConnection(): LedgerConnection {
    if (!this.connection) {
      throw new Error('Not connected to ledger. Call connect() first.');
    }
    return this.connection;
  }

  /**
   * Get the connected party
   */
  getParty(): Party {
    return this.party;
  }

  /**
   * Check if currently connected
   */
  isConnected(): boolean {
    return this.connection !== null;
  }

  /**
   * Disconnect from the ledger
   */
  async disconnect(): Promise<void> {
    if (this.connection) {
      try {
        this.connection = null;
        logger.info('Disconnected from Daml HTTP JSON API', { party: this.party });
      } catch (error) {
        logger.error('Error during disconnect', { error, party: this.party });
      }
    }
  }

  /**
   * Resolve party names to full Party IDs
   */
  async resolveParties(partyNames: string[]): Promise<{ [key: string]: Party }> {
    const resolvedParties: { [key: string]: Party } = {};
    
    try {
      logger.info('Resolving party names to full Party IDs using ledger API');
      
      const knownParties = await this.getConnection().client?.listKnownParties();

      logger.debug('Retrieved known parties from ledger', { 
        count: knownParties.length,
        parties: knownParties.map(p => ({ identifier: p.identifier, displayName: p.displayName }))
      });

      // Resolve each party name
      for (const partyName of partyNames) {
        const resolvedParty = this.findPartyByName(partyName, knownParties);
        
        if (resolvedParty) {
          resolvedParties[partyName] = resolvedParty.identifier;
          logger.debug('Resolved party', { 
            inputName: partyName, 
            resolvedId: resolvedParty.identifier,
            displayName: resolvedParty.displayName 
          });
        } else {
          // If exact match not found, try partial matching
          const partialMatch = this.findPartyByPartialName(partyName, knownParties);
          
          if (partialMatch) {
            resolvedParties[partyName] = partialMatch.identifier;
            logger.warn('Using partial match for party resolution', {
              inputName: partyName,
              resolvedId: partialMatch.identifier,
              displayName: partialMatch.displayName,
              message: 'Consider using exact party names for better reliability'
            });
          } else {
            // If no match found, use the original name and log a warning
            resolvedParties[partyName] = partyName;
            logger.warn('Party not found on ledger, using input name as-is', {
              inputName: partyName,
              availableParties: knownParties.map(p => p.displayName || p.identifier),
              message: 'This may cause script execution failure if the party does not exist'
            });
          }
        }
      }
      
      logger.info('Party resolution completed', { 
        requestedCount: partyNames.length,
        resolvedCount: Object.keys(resolvedParties).length,
        resolvedParties 
      });
      
      return resolvedParties;
      
    } catch (error) {
      logger.error('Failed to resolve parties using ledger API, falling back to input names', { 
        error: error instanceof Error ? error.message : 'Unknown error',
        partyNames 
      });

      // Fallback: use party names as-is
      for (const partyName of partyNames) {
        resolvedParties[partyName] = partyName as Party;
      }
      
      return resolvedParties;
    }
  }

  /**
   * Build the ledger URL based on configuration
   */
  private buildLedgerUrl(): string {
    return this.options.useTls 
      ? `https://${config.ledger.host}:${config.ledger.httpJsonPort}/`
      : `http://${config.ledger.host}:${config.ledger.httpJsonPort}/`;
  }

  /**
   * Create a development JWT token for the party
   */
  private createDevelopmentToken(party: Party): string {
    const header = {
      alg: 'HS256',
      typ: 'JWT'
    };
    
    const payload = {
      iss: 'development',
      sub: party,
      aud: 'daml-ledger-api',
      exp: Math.floor(Date.now() / 1000) + (60 * 60 * 24), // 24 hours
      iat: Math.floor(Date.now() / 1000),
      act: party,
      scope: 'daml_ledger_api'
    };

    const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = 'development-signature';
    
    return `${encodedHeader}.${encodedPayload}.${signature}`;
  }

  /**
   * Find a party by exact name match (checks both displayName and identifier)
   */
  private findPartyByName(
    partyName: string, 
    knownParties: PartyDetails[]
  ): PartyDetails | null {
    
    // First try exact match on display name
    const displayNameMatch = knownParties.find(p => p.displayName === partyName);
    if (displayNameMatch) {
      return displayNameMatch;
    }
    
    // Then try exact match on identifier
    const identifierMatch = knownParties.find(p => p.identifier === partyName);
    if (identifierMatch) {
      return identifierMatch;
    }
    
    // Try exact match on identifier without the hash part (e.g., "Alice" matches "Alice::12345...")
    const shortIdentifierMatch = knownParties.find(p => 
      p.identifier.startsWith(partyName + '::') || p.identifier === partyName
    );
    if (shortIdentifierMatch) {
      return shortIdentifierMatch;
    }
    
    return null;
  }

  /**
   * Find a party by partial name match (case-insensitive, contains match)
   */
  private findPartyByPartialName(
    partyName: string, 
    knownParties: PartyDetails[]
  ): PartyDetails | null {
    
    const lowerPartyName = partyName.toLowerCase();
    
    // Try partial match on display name
    const displayNameMatch = knownParties.find(p => 
      p.displayName && p.displayName.toLowerCase().includes(lowerPartyName)
    );
    if (displayNameMatch) {
      return displayNameMatch;
    }
    
    // Try partial match on identifier (before the :: part)
    const identifierMatch = knownParties.find(p => 
      p.identifier.split('::')[0].toLowerCase().includes(lowerPartyName)
    );
    if (identifierMatch) {
      return identifierMatch;
    }
    
    return null;
  }
}

/**
 * Utility function to create a DamlClient instance for a specific party
 */
export function createDamlClient(party: Party, options?: Partial<DamlClientOptions>): DamlClient {
  return new DamlClient(party, options);
}

/**
 * Utility function to extract party display name from full party ID
 */
export function extractPartyDisplayName(fullPartyId: string): string {
  const parts = fullPartyId.split('::');
  return parts.length > 1 ? parts[0] : fullPartyId;
} 