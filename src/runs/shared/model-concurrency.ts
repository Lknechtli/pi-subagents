import { Semaphore } from "./parallel-utils.ts";

// Per-model dispatch gating for subagent launches.
//
// A model reference is the string the caller passed as the child's model,
// usually "provider/model-id", optionally with a ":thinking" suffix. The
// provider is the segment before the first "/". When config.serializedProviders
// is an array, models whose provider appears in it are gated through a lane of
// their own: one lane per model reference (thinking suffix stripped), each
// capped at config.globalConcurrencyLimit. Models on providers outside
// serializedProviders, models named in config.parallelModels (full reference or
// bare id), and children with no model set at dispatch time pass through
// ungated. When serializedProviders is absent, every dispatch shares one
// semaphore capped at the fallback limit, the pre-patch global behavior.
// An explicit empty serializedProviders array selects per-model mode with
// nothing serialized, so every dispatch is ungated.
export interface ModelGateConfig {
	globalConcurrencyLimit?: number;
	serializedProviders?: readonly string[];
	parallelModels?: readonly string[];
}

export interface ModelGate {
	semaphoreFor(modelRef: unknown): Semaphore | null;
}

export function createModelGate(config: ModelGateConfig, fallbackLimit: number): ModelGate {
	const limit = typeof config.globalConcurrencyLimit === "number"
		&& Number.isInteger(config.globalConcurrencyLimit)
		&& config.globalConcurrencyLimit >= 1
		? config.globalConcurrencyLimit
		: fallbackLimit;
	const perModel = Array.isArray(config.serializedProviders);
	const serializedProviders = new Set(stringList(config.serializedProviders));
	const parallelModels = new Set(stringList(config.parallelModels));
	const lanes = new Map<string, Semaphore>();
	let global: Semaphore | undefined;
	return {
		semaphoreFor(modelRef: unknown): Semaphore | null {
			if (!perModel) {
				if (global === undefined) {
					global = new Semaphore(limit);
				}
				return global;
			}
			const raw = typeof modelRef === "string" ? modelRef.trim() : "";
			if (!raw) {
				return null;
			}
			const colon = raw.lastIndexOf(":");
			const ref = colon === -1 ? raw : raw.slice(0, colon);
			const slash = ref.indexOf("/");
			const bareId = slash === -1 ? ref : ref.slice(slash + 1);
			if (parallelModels.has(ref) || parallelModels.has(bareId)) {
				return null;
			}
			if (slash === -1) {
				return null;
			}
			const provider = ref.slice(0, slash);
			if (!serializedProviders.has(provider)) {
				return null;
			}
			let lane = lanes.get(ref);
			if (!lane) {
				lane = new Semaphore(limit);
				lanes.set(ref, lane);
			}
			return lane;
		},
	};
}

function stringList(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim())
		: [];
}