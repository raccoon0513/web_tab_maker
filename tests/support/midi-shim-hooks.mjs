// register-midi-shim.mjs가 등록하는 모듈 찾기 규칙: '@tonejs/midi' → tonejs-midi-shim.mjs
const SHIM = new URL('./tonejs-midi-shim.mjs', import.meta.url).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@tonejs/midi' && context.parentURL !== SHIM) {
    return { url: SHIM, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
