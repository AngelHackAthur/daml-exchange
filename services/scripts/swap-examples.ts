#!/usr/bin/env node

import SwapRequestCreator, { SwapRequestParams, SwapRequestOptions } from './createSwapRequest';
import { logger } from '../src/logger';
import { Party } from '@daml/types';

// Example swap scenarios
const EXAMPLES = require('./swap-examples-data.json') as { [key: string]: SwapRequestParams };

export class SwapExamples {
  async runExample(exampleName: keyof typeof EXAMPLES, options: SwapRequestOptions = { executeDirectly: true }): Promise<void> {
    const params = EXAMPLES[exampleName];
    if (!params) {
      throw new Error(`Unknown example: ${exampleName}`);
    }

    // Create a new SwapRequestCreator for this example with the swapper party
    const creator = new SwapRequestCreator(params.swapper as Party);

    try {
      logger.info(`Running example: ${exampleName}`, { params, options });
      
      await creator.connect();
      const result = await creator.createSwapRequest(params, options);
      
      if (result.success) {
        if (options.executeDirectly) {
          console.log(`✅ Example '${exampleName}' executed successfully on the ledger`);
          if (result.contractId && result.contractId !== 'command-generated') {
            console.log(`📄 Contract ID: ${result.contractId}`);
          }
          if (result.scriptOutput) {
            console.log('📋 Script Output:');
            console.log(result.scriptOutput);
          }
        } else {
          console.log(`✅ Example '${exampleName}' command generated successfully`);
          console.log(`📄 Run the following command to create the swap request:`);
          console.log('');
          console.log(result.scriptOutput);
          console.log('');
        }
      } else {
        console.error(`❌ Example '${exampleName}' failed: ${result.error}`);
        if (result.scriptOutput) {
          console.error('Script output:', result.scriptOutput);
        }
      }
      
    } catch (error) {
      logger.error(`Failed to run example ${exampleName}`, { error, params });
      console.error(`❌ Example '${exampleName}' failed:`, error);
    } finally {
      await creator.disconnect();
    }
  }

  async runAllExamples(options: SwapRequestOptions = { executeDirectly: true }): Promise<void> {
    const exampleNames = Object.keys(EXAMPLES) as (keyof typeof EXAMPLES)[];
    
    console.log(`🚀 Running ${exampleNames.length} swap examples...`);
    console.log('');
    
    for (const exampleName of exampleNames) {
      console.log(`▶️  Running example: ${exampleName}`);
      await this.runExample(exampleName, options);
      console.log('');
    }
    
    console.log('✅ All examples completed');
  }

  listExamples(): void {
    console.log('📋 Available swap examples:');
    console.log('');
    
    Object.entries(EXAMPLES).forEach(([name, params]) => {
      console.log(`🔸 ${name}:`);
      console.log(`   Swapper: ${params.swapper}`);
      console.log(`   ${params.inputAmount} ${params.inputTokenSymbol} → ${params.expectedOutputAmount} ${params.outputTokenSymbol}`);
      console.log(`   Slippage: ${(params.slippageTolerance * 100).toFixed(1)}%`);
      console.log('');
    });
  }
}

// CLI interface
async function main() {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args.includes('--help')) {
    console.log(`
Usage: node swap-examples.js <command> [example-name] [options]

Commands:
  list                   List all available examples
  run <example-name>     Run a specific example
  run-all               Run all examples
  
Examples:
  node swap-examples.js list
  node swap-examples.js run usdcToBtc
  node swap-examples.js run btcToUsdc --generate-only
  node swap-examples.js run-all

Options:
  --generate-only       Generate commands only (don't execute)
  --help               Show this help message

Available examples: ${Object.keys(EXAMPLES).join(', ')}
    `);
    process.exit(0);
  }

  const [command, exampleName, ...optionArgs] = args;
  const options: SwapRequestOptions = {
    executeDirectly: !optionArgs.includes('--generate-only')
  };

  const examples = new SwapExamples();

  try {
    switch (command) {
      case 'list':
        examples.listExamples();
        break;
        
      case 'run':
        if (!exampleName) {
          console.error('Example name required for run command');
          console.error(`Available examples: ${Object.keys(EXAMPLES).join(', ')}`);
          process.exit(1);
        }
        
        if (!(exampleName in EXAMPLES)) {
          console.error(`Unknown example: ${exampleName}`);
          console.error(`Available examples: ${Object.keys(EXAMPLES).join(', ')}`);
          process.exit(1);
        }
        
        await examples.runExample(exampleName as keyof typeof EXAMPLES, options);
        break;
        
      case 'run-all':
        await examples.runAllExamples(options);
        break;
        
      default:
        console.error(`Unknown command: ${command}`);
        console.error('Use --help for usage information');
        process.exit(1);
    }
  } catch (error) {
    console.error('Error:', error);
    process.exit(1);
  }
}

// Run CLI if this file is executed directly
if (require.main === module) {
  main().catch(console.error);
}

export default SwapExamples; 