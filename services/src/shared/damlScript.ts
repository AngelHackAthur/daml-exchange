import { Party } from "@daml/types";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { DamlClient } from "./damlClient";
import { config } from "../config";
import { logger } from "../logger";

export interface DamlScriptResult {
	success: boolean;
	output: string;
	error?: string;
}

/**
 * Daml Script execution functionality
 * Extends DamlClient to inherit connection and party resolution capabilities
 */
export class DamlScript extends DamlClient {
	constructor(party: Party) {
		super(party, {
			timeout: 60000, // Longer timeout for script execution
		});
	}

	protected generateScriptCommandArgs(
		scriptName: string,
		params: any,
		inputFileName: string,
	): string[] {
		// Generate a daml script command that can be run to create the swap request
		const scriptArgs = [
			`script`,
			`--dar=../.daml/dist/exchange-0.0.1.dar`,
			`--script-name=${scriptName}`,
			`--input-file=${inputFileName}`,
			`--ledger-host=${config.ledger.host}`,
			`--ledger-port=${config.ledger.port}`, // Use gRPC port for Daml scripts
		];

		return scriptArgs;
	}

	protected generateDamlScript(scriptName: string, params: any): string {
		const inputFileName = `<(echo '${JSON.stringify(params)}')`;
		const scriptArgs = this.generateScriptCommandArgs(
			scriptName,
			params,
			inputFileName,
		);
		return `daml ${scriptArgs.join(" ")}`;
	}

	protected async executeDamlScript(
		scriptName: string,
		params: any,
		inputFileName: string,
	): Promise<DamlScriptResult> {
		try {
      // Create a temporary input file with the parameters
      const inputFilePath = path.join(process.cwd(), inputFileName);
      fs.writeFileSync(inputFilePath, JSON.stringify(params, null, 2));

			// Prepare the daml script command arguments
			const args = this.generateScriptCommandArgs(
				scriptName,
				params,
				inputFileName,
			);

			logger.debug("Executing daml script", { args });

			// Execute the daml script command
			const result = await this.spawnDamlCommand(args);

      // Clean up temporary file
			try {
				fs.unlinkSync(inputFilePath);
				logger.debug("Cleaned up temporary input file", {
					inputFilePath,
				});
			} catch (cleanupError) {
				logger.warn("Failed to clean up temporary file", {
					inputFilePath,
					error: cleanupError,
				});
			}

			return result;
		} catch (error) {
			logger.error("Error executing Daml script", { error, scriptName });
			return {
				success: false,
				output: "",
				error: error instanceof Error ? error.message : "Unknown error",
			};
		}
	}

	private spawnDamlCommand(args: string[]): Promise<DamlScriptResult> {
		return new Promise((resolve) => {
			let stdout = "";
			let stderr = "";

			logger.debug("Spawning daml command", { command: "daml", args });

			const child = spawn("daml", args, {
				cwd: process.cwd(),
				stdio: ["pipe", "pipe", "pipe"],
				shell: false,
			});

			child.stdout?.on("data", (data) => {
				const output = data.toString();
				stdout += output;
				logger.debug("Script stdout:", output.trim());
			});

			child.stderr?.on("data", (data) => {
				const output = data.toString();
				stderr += output;
				logger.debug("Script stderr:", output.trim());
			});

			child.on("close", (code) => {
				logger.debug("Daml script process closed", {
					code,
					stdout: stdout.trim(),
					stderr: stderr.trim(),
				});

				if (code === 0) {
					resolve({
						success: true,
						output: stdout.trim(),
					});
				} else {
					resolve({
						success: false,
						output: stdout.trim(),
						error:
							stderr.trim() || `Process exited with code ${code}`,
					});
				}
			});

			child.on("error", (error) => {
				logger.error("Failed to start daml command", { error });
				resolve({
					success: false,
					output: "",
					error: `Failed to start daml command: ${error.message}`,
				});
			});
		});
	}
}
