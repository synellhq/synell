import { createMemoryStore } from "../../src/lib/store/memory.ts";
import { runStoreContract } from "./store-contract.mjs";

runStoreContract("memory store", ({ now }) => createMemoryStore({ now }));
