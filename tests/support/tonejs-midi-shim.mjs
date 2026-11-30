// CommonJS인 @tonejs/midi를 require로 읽어서 { Midi }로 내보냄
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
export const { Midi } = require('@tonejs/midi');
