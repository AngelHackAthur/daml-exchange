#!/usr/bin/env node

import { Party, ContractId, Text } from "@daml/types";
import { DamlScript, DamlScriptResult } from "../src/shared/damlScript";
import { config } from "../src/config";
import { logger } from "../src/logger";
import { TokenPair } from "@daml.js/exchange-0.0.1/lib/Exchange/TokenPair";

// Define interfaces for the script parameters
export interface SwapRequestParams {
	swapper: string;
	admin: string;
	liquidityProvider: string;
	inputTokenOwner: string;
	inputTokenSymbol: string;
	outputTokenOwner: string;
	outputTokenSymbol: string;
	inputAmount: number;
	expectedOutputAmount: number;
	slippageTolerance: number;
	registryKey?: string;
}

export interface SwapRequestScriptCommandParams {
	swapper: string;
	admin: string;
	liquidityProvider: string;
	inputTokenLedgerKey: [Party, Party, string];
	tokenPairKey: [string, [Party, string], [Party, string]];
	inputAmount: string;
	expectedOutputAmount: string;
	slippageTolerance: string;
	registryKey: Party;
}

export interface TokenPairQueryResult {
	tokenPairKey: [string, [Party, string], [Party, string]];
	found: boolean;
}

export interface SwapRequestOptions {
	executeDirectly?: boolean; // If true, execute the script directly, if false, just return the command
}

export interface CreateSwapResult {
	success: boolean;
	contractId?: string;
	error?: string;
	scriptOutput?: string;
}

export class SwapRequestCreator extends DamlScript {
	constructor(party: Party) {
		super(party);
	}

	async createSwapRequest(
		params: SwapRequestParams,
		options: SwapRequestOptions = { executeDirectly: true },
	): Promise<CreateSwapResult> {
		if (!this.isConnected()) {
			throw new Error("Not connected to ledger. Call connect() first.");
		}

		try {
			const scriptName = "Scripts.SwapUtils:createSwapScript";
			const scriptParams = await this.createSwapRequestScriptCommand(
				params,
			);
			const inputFileName = `swap-params-${Date.now()}.json`;

			logger.debug(
				"Prepared script parameters with resolved parties",
				scriptParams,
			);

			if (options.executeDirectly) {
				// Execute the Daml script directly
				logger.info("Executing Daml script to create swap request...");

				const scriptResult = await this.executeDamlScript(
					scriptName,
					scriptParams,
					inputFileName,
				);

				if (scriptResult.success) {
					// Script executed successfully
					logger.info("Swap request created successfully");

					return {
						success: true,
						contractId: "script-executed-successfully",
						scriptOutput: scriptResult.output,
					};
				} else {
					logger.error("Daml script execution failed", {
						error: scriptResult.error,
					});
					return {
						success: false,
						error: scriptResult.error || "Script execution failed",
						scriptOutput: scriptResult.output,
					};
				}
			} else {
				// Generate command for manual execution
				logger.info(
					"Generating Daml script command for manual execution...",
				);

				// const scriptCommand = this.createSwapRequestScriptCommand(scriptParams);
				const scriptCommand = this.generateDamlScript(
					scriptName,
					scriptParams,
				);

				logger.info(
					"To create the swap request, run the following command:",
					{ command: scriptCommand },
				);

				return {
					success: true,
					contractId: "command-generated",
					scriptOutput: scriptCommand,
				};
			}
		} catch (error) {
			logger.error("Failed to create swap request", { error, params });
			return {
				success: false,
				error: error instanceof Error ? error.message : "Unknown error",
			};
		}
	}

	// private createSwapRequestScriptCommand(params: SwapRequestParams): string {
	//   // Generate a daml script command that can be run to create the swap request
	//   // Determine BTC and USDC owners for correct TokenPair key ordering
	//   const isBtcInput = params.inputTokenSymbol.toLowerCase() === 'btc';
	//   const btcOwner = isBtcInput ? params.inputTokenOwner : params.outputTokenOwner;
	//   const usdcOwner = isBtcInput ? params.outputTokenOwner : params.inputTokenOwner;

	//   // const scriptArgs = [
	//   //   `--input-file=<(echo '{"swapper":"${params.swapper}","admin":"${params.admin}","liquidityProvider":"${params.liquidityProvider}","inputTokenLedgerKey":["${params.inputTokenOwner}","${params.swapper}"],"tokenPairKey":["${params.admin}",["${btcOwner}","BTC"],["${usdcOwner}","USDC"]],"inputAmount":"${params.inputAmount}","expectedOutputAmount":"${params.expectedOutputAmount}","slippageTolerance":"${params.slippageTolerance}","registryKey":"${params.registryKey || params.admin}"}')`,
	//   //   `--dar=.daml/dist/exchange-0.0.1.dar`,
	//   //   `--script-name=Scripts.SwapUtils:createSwapScript`,
	//   //   `--ledger-host=${config.ledger.host}`,
	//   //   `--ledger-port=${config.ledger.port}` // Use gRPC port for Daml scripts
	//   // ];
	//   const scriptParams = {
	//     swapper: params.swapper,
	//     admin: params.admin,
	//     liquidityProvider: params.liquidityProvider,
	//     inputTokenLedgerKey: [params.inputTokenOwner, params.swapper],
	//     tokenPairKey: [params.admin, [btcOwner, "BTC"], [usdcOwner, "USDC"]],
	//     inputAmount: params.inputAmount.toString(),
	//     expectedOutputAmount: params.expectedOutputAmount.toString(),
	//     slippageTolerance: params.slippageTolerance.toString(),
	//     registryKey: params.registryKey || params.admin
	//   };

	//   return this.generateScriptCommand(scriptParams);
	// }

	/**
	 * Find the TokenPair that contains both tokens by querying all visible TokenPairs
	 * Much simpler than guessing orderings!
	 */
	private async findTokenPairKey(
		admin: string,
		inputToken: { owner: string; symbol: string },
		outputToken: { owner: string; symbol: string }
	): Promise<[string, [string, string], [string, string]]> {
		try {
			if (!this.isConnected()) {
				throw new Error("Not connected to ledger. Call connect() first.");
			}

			const { client } = this.getConnection();

			// Query all TokenPairs for this admin
			const allTokenPairs = await client.query(TokenPair, { admin });

			logger.debug("Searching through visible TokenPairs", {
				totalPairs: allTokenPairs.length,
				inputToken,
				outputToken,
				admin
			});

			// Find the TokenPair that contains both our tokens using the key field directly
			for (const tokenPair of allTokenPairs) {
				const baseToken = {
					owner: tokenPair.key._2._1,
					symbol: tokenPair.key._2._2
				};
				const quoteToken = {
					owner: tokenPair.key._3._1,
					symbol: tokenPair.key._3._2
				};

				// Check if this TokenPair contains both our tokens (in either order)
				const hasInputToken = 
					(baseToken.owner === inputToken.owner && baseToken.symbol === inputToken.symbol) ||
					(quoteToken.owner === inputToken.owner && quoteToken.symbol === inputToken.symbol);

				const hasOutputToken = 
					(baseToken.owner === outputToken.owner && baseToken.symbol === outputToken.symbol) ||
					(quoteToken.owner === outputToken.owner && quoteToken.symbol === outputToken.symbol);

				if (hasInputToken && hasOutputToken) {
					const tokenPairKey: [string, [string, string], [string, string]] = [
						tokenPair.key._1, // admin
						[baseToken.owner, baseToken.symbol], // base token
						[quoteToken.owner, quoteToken.symbol] // quote token
					];

					logger.debug("Found matching TokenPair", {
						tokenPairKey,
						baseToken,
						quoteToken
					});

					return tokenPairKey;
				}
			}

			// No matching TokenPair found
			throw new Error(
				`No TokenPair found containing both tokens ${inputToken.symbol} and ${outputToken.symbol}. ` +
				`Ensure a TokenPair contract exists with admin ${admin} for these tokens.`
			);

		} catch (error) {
			logger.error("Error finding TokenPair", {
				error: error instanceof Error ? error.message : "Unknown error",
				inputToken,
				outputToken,
				admin
			});
			throw error;
		}
	}

	private async createSwapRequestScriptCommand(
		params: SwapRequestParams,
	): Promise<SwapRequestScriptCommandParams> {
		logger.info("Creating swap request with parameters", params);

		// Resolve party display names to full Party IDs using shared client
		const resolvedParties = await this.resolveParties([
			params.swapper,
			params.admin,
			params.liquidityProvider,
			params.inputTokenOwner,
			params.outputTokenOwner,
		]);

		logger.debug("Resolved parties", resolvedParties);

		// Prepare the script parameters in the format expected by createSwapScript (SwapParams record)
		const inputToken = {
			owner: resolvedParties[params.inputTokenOwner],
			symbol: params.inputTokenSymbol
		};
		const outputToken = {
			owner: resolvedParties[params.outputTokenOwner],
			symbol: params.outputTokenSymbol
		};

		// Find the correct TokenPair key ordering
		const tokenPairKey = await this.findTokenPairKey(
			resolvedParties[params.admin],
			inputToken,
			outputToken
		);

		const scriptParams: SwapRequestScriptCommandParams = {
			swapper: resolvedParties[params.swapper],
			admin: resolvedParties[params.admin],
			liquidityProvider: resolvedParties[params.liquidityProvider],
			inputTokenLedgerKey: [
				resolvedParties[params.inputTokenOwner],
				resolvedParties[params.swapper],
				params.inputTokenSymbol,
			],
			tokenPairKey,
			inputAmount: params.inputAmount.toString(),
			expectedOutputAmount: params.expectedOutputAmount.toString(),
			slippageTolerance: params.slippageTolerance.toString(),
			registryKey: resolvedParties[params.registryKey || params.admin],
		};

		return scriptParams;
	}
}

// CLI interface
async function main() {
	const args = process.argv.slice(2);

	if (args.length === 0 || args.includes("--help")) {
		console.log(`
Usage: node createSwapRequest.js [options]

Options:
  --swapper <party>              Party initiating the swap
  --admin <party>                Exchange admin party
  --liquidity-provider <party>   Liquidity provider party
  --input-token-owner <party>    Owner of the input token
  --input-token-symbol <symbol>  Symbol of the input token (e.g., USDC)
  --output-token-owner <party>   Owner of the output token
  --output-token-symbol <symbol> Symbol of the output token (e.g., BTC)
  --input-amount <amount>        Amount of input token to swap
  --expected-output <amount>     Expected minimum output amount
  --slippage <percentage>        Slippage tolerance (e.g., 0.05 for 5%)
  --registry-key <party>         Registry key (optional, defaults to admin)
  --generate-only                Generate command only (don't execute)
  --help                         Show this help message

Example (direct execution):
  node createSwapRequest.js \\
    --swapper Alice \\
    --admin Admin \\
    --liquidity-provider LP \\
    --input-token-owner UsdcOwner \\
    --input-token-symbol USDC \\
    --output-token-owner BtcOwner \\
    --output-token-symbol BTC \\
    --input-amount 1095.12 \\
    --expected-output 0.01 \\
    --slippage 0.05

Example (generate command only):
  node createSwapRequest.js \\
    --generate-only \\
    --swapper Alice \\
    ... [other options]
    `);
		process.exit(0);
	}

	// Parse command line arguments
	const params: Partial<SwapRequestParams> = {};
	const options: SwapRequestOptions = { executeDirectly: true };

	for (let i = 0; i < args.length; i++) {
		const key = args[i];

		if (key === "--generate-only") {
			options.executeDirectly = false;
			continue;
		}

		const value = args[i + 1];

		switch (key) {
			case "--swapper":
				params.swapper = value;
				i++; // Skip the value in next iteration
				break;
			case "--admin":
				params.admin = value;
				i++;
				break;
			case "--liquidity-provider":
				params.liquidityProvider = value;
				i++;
				break;
			case "--input-token-owner":
				params.inputTokenOwner = value;
				i++;
				break;
			case "--input-token-symbol":
				params.inputTokenSymbol = value;
				i++;
				break;
			case "--output-token-owner":
				params.outputTokenOwner = value;
				i++;
				break;
			case "--output-token-symbol":
				params.outputTokenSymbol = value;
				i++;
				break;
			case "--input-amount":
				params.inputAmount = parseFloat(value);
				i++;
				break;
			case "--expected-output":
				params.expectedOutputAmount = parseFloat(value);
				i++;
				break;
			case "--slippage":
				params.slippageTolerance = parseFloat(value);
				i++;
				break;
			case "--registry-key":
				params.registryKey = value;
				i++;
				break;
		}
	}

	// Validate required parameters
	const required = [
		"swapper",
		"admin",
		"liquidityProvider",
		"inputTokenOwner",
		"inputTokenSymbol",
		"outputTokenOwner",
		"outputTokenSymbol",
		"inputAmount",
		"expectedOutputAmount",
		"slippageTolerance",
	];

	const missing = required.filter((key) => !(key in params));
	if (missing.length > 0) {
		console.error(`Missing required parameters: ${missing.join(", ")}`);
		process.exit(1);
	}

	try {
		const creator = new SwapRequestCreator(params.swapper! as Party);
		await creator.connect();

		const result = await creator.createSwapRequest(
			params as SwapRequestParams,
			options,
		);

		if (result.success) {
			if (options.executeDirectly) {
				console.log(
					"✅ Swap request created successfully on the ledger",
				);
				if (
					result.contractId &&
					result.contractId !== "command-generated" &&
					result.contractId !== "script-executed-successfully"
				) {
					console.log(`📄 Contract ID: ${result.contractId}`);
				}
				if (result.scriptOutput) {
					console.log("📋 Script Output:");
					console.log(result.scriptOutput);
				}
			} else {
				console.log("✅ Command generated successfully");
				console.log(
					"📄 Run the following command to create the swap request:",
				);
				console.log("");
				console.log(result.scriptOutput);
				console.log("");
			}
		} else {
			console.error(`❌ Failed to create swap request: ${result.error}`);
			if (result.scriptOutput) {
				console.error("Script output:", result.scriptOutput);
			}
			process.exit(1);
		}

		await creator.disconnect();
	} catch (error) {
		console.error("Error:", error);
		process.exit(1);
	}
}

// Run CLI if this file is executed directly
if (require.main === module) {
	main().catch(console.error);
}

export default SwapRequestCreator;
 