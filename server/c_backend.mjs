import fs from "node:fs";
import { spawn } from "node:child_process";

export function runCBinary(payload, abortSignal, binaryPath, rootDir, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(binaryPath)) {
      reject(
        new Error(
          `Compiled C backend not found at ${binaryPath}. Run launch script or compile pbwt-studio-api.`
        )
      );
      return;
    }

    const child = spawn(binaryPath, [], {
      cwd: rootDir,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"]
    });

    const outChunks = [];
    const errChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error("C backend execution timed out."));
      }
    }, timeoutMs);

    const onAbort = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        child.kill();
        reject(new Error("Request aborted by client."));
      }
    };
    if (abortSignal) {
      abortSignal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (d) => outChunks.push(d));
    child.stderr.on("data", (d) => errChunks.push(d));

    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener("abort", onAbort);
        reject(err);
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (abortSignal) abortSignal.removeEventListener("abort", onAbort);

      const stdoutText = Buffer.concat(outChunks).toString("utf8").trim();
      const stderrText = Buffer.concat(errChunks).toString("utf8").trim();

      if (code !== 0 && !stdoutText) {
        reject(new Error(stderrText || `C backend exited with status ${code}.`));
        return;
      }

      try {
        resolve(JSON.parse(stdoutText));
      } catch {
        reject(
          new Error(
            `Malformed JSON from C backend: ${stdoutText.slice(0, 200)} ${stderrText}`
          )
        );
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}
