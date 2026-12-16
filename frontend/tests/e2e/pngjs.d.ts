declare module 'pngjs' {
  export interface PNGWithMetadata {
    width: number
    height: number
    data: Uint8Array
  }
  export class PNG {
    width: number
    height: number
    data: Uint8Array
    constructor(opts: { width: number; height: number })
    static sync: {
      read(buffer: Uint8Array): PNGWithMetadata
      write(png: PNG): Uint8Array
    }
  }
}
