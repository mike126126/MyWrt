declare module 'pngjs' {
  export interface PNGWithMetadata {
    width: number
    height: number
    data: Uint8Array
  }
  export const PNG: {
    sync: {
      read(buffer: Uint8Array): PNGWithMetadata
    }
  }
}
