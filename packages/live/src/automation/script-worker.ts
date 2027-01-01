import { encodeJson } from "@stream3/contracts/developer-json";
import * as Schema from "effect/Schema";
import { scriptLimits } from "@stream3/contracts/automation-script-limits";
import {
  ScriptWorkerStartSchema,
  ScriptWorkerReplySchema,
  assertScriptMessageSize,
  type ScriptWorkerMessage,
} from "./script-protocol.ts";
import { scriptGuestError } from "./script-source.ts";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  type QuickJSDeferredPromise,
} from "quickjs-emscripten-core";
// Trusted supervisor code only. Authored JavaScript executes exclusively inside WASM.
process.once("disconnect", () => process.exit(1));
const send = (message: ScriptWorkerMessage, callback?: () => void) => {
  assertScriptMessageSize(message);
  if (callback) process.send?.(message, callback);
  else process.send?.(message);
};
const fail = (error: unknown) => {
  send(
    {
      type: "error",
      message: (error instanceof Error ? error.message : String(error)).slice(
        0,
        scriptLimits.errorCharacters,
      ),
    },
    () => process.exit(1),
  );
};
process.once("message", async (raw: unknown) => {
  try {
    assertScriptMessageSize(raw);
    const message = Schema.decodeUnknownSync(ScriptWorkerStartSchema)(raw);
    const engine = await newQuickJSWASMModuleFromVariant(
      newVariant(variant, {
        wasmMemory: new WebAssembly.Memory({
          initial: scriptLimits.wasmInitialPages,
          maximum: scriptLimits.wasmMaximumPages,
        }),
      }),
    );
    const runtime = engine.newRuntime();
    runtime.setMemoryLimit(scriptLimits.memoryBytes);
    runtime.setMaxStackSize(scriptLimits.stackBytes);
    const deadline = performance.now() + scriptLimits.wallMs;
    runtime.setInterruptHandler(() => performance.now() >= deadline);
    runtime.setModuleLoader(() => {
      throw new Error("Script imports are disabled");
    });
    const vm = runtime.newContext();
    let pending: QuickJSDeferredPromise | undefined;
    let sequence = 0;
    const rpc = vm.newFunction("rpc", (handle) => {
      if (pending || sequence >= scriptLimits.calls)
        throw new Error("Await each broker call; at most 32 calls per script");
      const json = vm.getString(handle);
      const call = {
        type: "call",
        sequence: sequence + 1,
        json,
      } satisfies ScriptWorkerMessage;
      assertScriptMessageSize(call);
      pending = vm.newPromise();
      sequence = call.sequence;
      send(call);
      return pending.handle;
    });
    vm.setProp(vm.global, "__rpc", rpc);
    rpc.dispose();
    // Evaluate separately so guest stack locations do not include broker bootstrap lines.
    const action = vm.evalCode(message.code, "automation.ts");
    if (action.error) {
      const error = vm.dump(action.error);
      action.error.dispose();
      throw new Error(scriptGuestError(error, "Script failed"));
    }
    vm.setProp(vm.global, "__action", action.value);
    action.value.dispose();
    const bootstrap = `(() => {
      const action = globalThis.__action;
      delete globalThis.__action;
      const send = globalThis.__rpc;
      delete globalThis.__rpc;
      const freeze = value => { if(value && typeof value === 'object') { for(const item of Object.values(value)) freeze(item); Object.freeze(value); } return value; };
      const encode = ${encodeJson.toString()};
      const call = async (method, input) => { const reply = JSON.parse(await send(encode({ method, input }))); if(reply.error) throw new Error(reply.error); return reply.result; };
      const ctx = freeze({ ...${JSON.stringify(message.context)},
        variables: { commit: changes=>call("variables.commit",{changes}), get: (scope,key) => call('variables.get',{scope,key}), set: (scope,key,value) => call('variables.set',{scope,key,value}), increment: (scope,key,value=1) => call('variables.increment',{scope,key,value}), delete: (scope,key) => call('variables.delete',{scope,key}) },
        operations: { invoke: (operation,input={},connectionId) => call('operations.invoke',{operation,input,connectionId}) },
        log: message => call('log',{message})
      });
      return Promise.resolve(action(ctx)).then(value => JSON.parse(encode(value)));
    })()`;
    const evaluated = vm.evalCode(bootstrap, "script-broker.js");
    if (evaluated.error) {
      const error = vm.dump(evaluated.error);
      evaluated.error.dispose();
      throw new Error(scriptGuestError(error, "Script failed"));
    }
    const promise = evaluated.value;
    let queued = false;
    const pump = () => {
      queued = false;
      try {
        for (let i = 0; i < 64 && runtime.hasPendingJob(); i++) {
          const jobs = runtime.executePendingJobs(1);
          if (jobs.error) {
            const error = vm.dump(jobs.error);
            jobs.error.dispose();
            throw new Error(scriptGuestError(error, "Script job failed"));
          }
        }
        const state = vm.getPromiseState(promise);
        if (state.type === "fulfilled") {
          if (pending)
            throw new Error("Await every broker call before returning");
          const value = vm.dump(state.value);
          state.value.dispose();
          const json = JSON.stringify(value);
          if (
            typeof json !== "string" ||
            Buffer.byteLength(json) > scriptLimits.resultBytes
          )
            throw new Error("Script result must be JSON under 64 KB");
          send({ type: "done", json }, () => process.exit(0));
          return;
        }
        if (state.type === "rejected") {
          const error = vm.dump(state.error);
          state.error.dispose();
          throw new Error(scriptGuestError(error, "Script rejected"));
        }
        if (runtime.hasPendingJob() && !queued) {
          queued = true;
          setImmediate(pump);
        }
      } catch (error) {
        fail(error);
      }
    };
    process.on("message", (raw: unknown) => {
      try {
        assertScriptMessageSize(raw);
        const reply = Schema.decodeUnknownSync(ScriptWorkerReplySchema)(raw);
        if (!pending || reply.sequence !== sequence)
          throw new Error("Invalid broker reply");
        const value = vm.newString(reply.json);
        pending.resolve(value);
        value.dispose();
        pending.dispose();
        pending = undefined;
        if (!queued) {
          queued = true;
          setImmediate(pump);
        }
      } catch (error) {
        fail(error);
      }
    });
    pump();
  } catch (error) {
    fail(error);
  }
});
