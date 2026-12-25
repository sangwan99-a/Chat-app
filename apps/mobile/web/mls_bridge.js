let wasmModule;
let loadPromise;

async function loadWasm() {
  if (!loadPromise) {
    loadPromise = (async () => {
      const module = await import('./pkg/chat_mls.js');
      await module.default();
      wasmModule = module;
      return module;
    })();
  }
  return loadPromise;
}

// wasm-bindgen returns owned Uint8Arrays. Copy them for Dart, then wipe the
// temporary JS view so protocol plaintext and private material are not left in
// an otherwise unreachable WebAssembly allocation.
function copyAndWipe(bytes) {
  try {
    return Uint8Array.from(bytes);
  } finally {
    bytes.fill(0);
  }
}

function withInput(bytes, operation) {
  try {
    return copyAndWipe(operation(bytes));
  } finally {
    // Dart transfers/copies inputs into JS typed arrays. Clear those temporary
    // arrays immediately after the synchronous OpenMLS operation.
    bytes.fill(0);
  }
}

const bridge = {
  async initialize() {
    await loadWasm();
    return true;
  },
  createSession(identity) {
    if (!wasmModule) throw new Error('OpenMLS WebAssembly has not been initialized.');
    let session;
    try {
      session = new wasmModule.WasmMlsSession(identity);
    } finally {
      identity.fill(0);
    }
    return {
      keyPackage: () => copyAndWipe(session.key_package()),
      createGroup: () => session.create_group(),
      addMember: (keyPackage) => withInput(keyPackage, (input) => session.add_member(input)),
      pendingCommit: () => copyAndWipe(session.pending_commit()),
      mergePendingCommit: () => session.merge_pending_commit(),
      exportRatchetTree: () => copyAndWipe(session.export_ratchet_tree()),
      joinWelcome: (welcome, tree) => {
        try {
          session.join_welcome(welcome, tree);
        } finally {
          welcome.fill(0);
          tree.fill(0);
        }
      },
      encrypt: (plaintext) => withInput(plaintext, (input) => session.encrypt(input)),
      decrypt: (ciphertext) => withInput(ciphertext, (input) => session.decrypt(input)),
      close: () => session.free(),
    };
  },
};

window.ChatMlsBridge = bridge;
export { bridge };
