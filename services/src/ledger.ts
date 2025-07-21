#!/usr/bin/env node

import { Party, Text, ContractId } from '@daml/types';
import { SwapRequest } from '@daml.js/exchange-0.0.1/lib/Exchange/TokenSwap';
import { TokenLedger, TokenTransferLock } from '@daml.js/exchange-0.0.1/lib/Currency/TokenLedger';
import { DamlClient, LedgerConnection } from './shared/damlClient';
import { config } from './config';
import { logger } from './logger';

/**
 * Enhanced Ledger Service for Liquidity Provider operations
 * Built on top of the shared DamlClient
 */
export class LedgerService extends DamlClient {
  constructor(party?: Party) {
    super(party || config.parties.liquidityProvider as Party);
  }

  async querySwapRequests(): Promise<any[]> {
    const { client, party } = this.getConnection();

    try {
      logger.debug('Querying SwapRequest contracts', { party });

      // const swapRequests = await client.query(SwapRequest);
      const swapRequests = await client.query(SwapRequest, { outputTokenLockCid: null });
      
      logger.info('Found SwapRequest contracts', { 
        count: swapRequests.length,
        party 
      });

      return swapRequests;
    } catch (error) {
      logger.error('Failed to query SwapRequest contracts', { error, party });
      throw error;
    }
  }

  async queryTokenLedgers(): Promise<any[]> {
    const { client, party } = this.getConnection();

    try {
      logger.debug('Querying TokenLedger contracts for liquidity provider', { party });

      const tokenLedgers = await client.query(TokenLedger);

      logger.info('Found TokenLedger contracts', { 
        count: tokenLedgers.length,
        party 
      });

      return tokenLedgers;
    } catch (error) {
      logger.error('Failed to query TokenLedger contracts', { error, party });
      throw error;
    }
  }

  async fetchInputTokenLock(contractId: ContractId<TokenTransferLock>): Promise<any> {
    const { client, party } = this.getConnection();

    try {
      logger.debug('Fetching TokenTransferLock contract', { contractId, party });
      
      const tokenLock = await client.fetch(TokenTransferLock, contractId);
      
      if (!tokenLock) {
        throw new Error(`TokenTransferLock contract not found: ${contractId}`);
      }

      logger.debug('Successfully fetched TokenTransferLock', { 
        contractId,
        symbol: tokenLock.payload.symbol,
        amount: tokenLock.payload.amount,
        party 
      });

      return tokenLock.payload;
    } catch (error) {
      logger.error('Failed to fetch TokenTransferLock contract', { error, contractId, party });
      throw error;
    }
  }

  async acceptSwapRequest(
    contractId: ContractId<SwapRequest>, 
    outputTokenLedgerKey: [Party, Party, Text]
  ): Promise<[any, any]> {
    const { client, party } = this.getConnection();

    try {
      logger.info('Accepting swap request', { 
        contractId, 
        outputTokenLedgerKey, 
        party 
      });
      
      // Convert JavaScript array to Daml Tuple2
      const tuple3Key = { _1: outputTokenLedgerKey[0], _2: outputTokenLedgerKey[1], _3: outputTokenLedgerKey[2] };
      
      const result = await client.exercise(
        SwapRequest.AcceptSwap,
        contractId,
        { outputTokenLedgerKey: tuple3Key }
      );

      logger.info('Successfully accepted swap request', { 
        contractId,
        lpTokenLedger: result[0],
        acceptedSwapRequest: result[1],
        party 
      });

      return result as [any, any];
    } catch (error) {
      logger.error('Failed to accept swap request', { 
        error, 
        contractId, 
        party 
      });
      throw error;
    }
  }

  async rejectSwapRequest(
    contractId: ContractId<SwapRequest>
  ): Promise<any> {
    const { client, party } = this.getConnection();
    
    try {
      logger.info('Rejecting swap request', { contractId, party });
      
      const result = await client.exercise(
        SwapRequest.RejectSwapRequest,
        contractId,
        {}
      );
      
      logger.info('Successfully rejected swap request', { 
        contractId,
        result,
        party 
      });
      
      return result[0]; // Extract the return value from the tuple
    } catch (error) {
      logger.error('Failed to reject swap request', { 
        error, 
        contractId, 
        party 
      });
      throw error;
    }
  }
} 