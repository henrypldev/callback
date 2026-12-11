import { blobSource, scanMbox } from '@job-tracker/domain/mbox'
import type { MboxSource } from '@job-tracker/domain/mbox'
import type { DocumentPickerAsset } from 'expo-document-picker'
import { File, FileMode } from 'expo-file-system'
import { Platform } from 'react-native'

import { withBytesInBlobs } from './byteBlob'

// An .mbox picked in the system file picker, as a source for scanMbox. A
// takeout can be several gigabytes, so the phone reads it from disk a block
// at a time and never holds the whole file.

const BLOCK = 1024 * 1024

function pickedMboxSource(asset: DocumentPickerAsset): MboxSource {
  if (Platform.OS === 'web') {
    if (!asset.file) {
      throw new Error('The browser gave no file')
    }
    return blobSource(asset.file)
  }
  const file = new File(asset.uri)
  return {
    size: file.size,
    async *chunks() {
      const handle = file.open(FileMode.ReadOnly)
      try {
        for (;;) {
          const bytes = await handle.readBytes(BLOCK)
          if (bytes.length === 0) {
            return
          }
          yield bytes
        }
      } finally {
        handle.close()
      }
    },
  }
}

export function scanPickedMbox(asset: DocumentPickerAsset, since: Date, onProgress: Parameters<typeof scanMbox>[2]) {
  const scan = () => scanMbox(pickedMboxSource(asset), since, onProgress)
  return Platform.OS === 'web' ? scan() : withBytesInBlobs(scan)
}
