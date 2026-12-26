import { describe, test, expect, mock } from 'bun:test';
import type { Document } from '@xcrong/docx-editor-core/types/document';
import { useFileIO, type UseFileIOOptions } from './useFileIO';

/**
 * `onSave` prop parity with React (#200): the save path serializes the document
 * once, hands the `.docx` bytes to `onSave`, and routes serializer failures to
 * the `error` emit — for both the File > Save download and the ref `save()`.
 */

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const SAVED_BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9, 8, 7]);

function savedBlob(): Blob {
  return new Blob([SAVED_BYTES], { type: DOCX_MIME });
}

function makeOptions(overrides: Partial<UseFileIOOptions>): UseFileIOOptions {
  return {
    loadBuffer: mock(async () => {}),
    loadParsedDocument: mock(() => {}),
    getDocument: () => null as Document | null,
    saveBlob: mock(async () => savedBlob()),
    extractCommentsAndChanges: mock(() => {}),
    emit: mock(() => {}),
    documentName: () => 'quarterly',
    getActiveView: () => null,
    nextTick: async () => {},
    ...overrides,
  };
}

/** Stub the anchor/object-URL globals `downloadCurrentDocument` touches. */
function withDownloadStubs(run: (clicked: { href: string; download: string }[]) => Promise<void>) {
  const clicked: { href: string; download: string }[] = [];
  const globals = globalThis as unknown as Record<string, unknown>;
  const previousWindow = globals.window;
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  globals.window = {
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            clicked.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
  };
  URL.createObjectURL = (() => 'blob:stub') as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;
  return run(clicked).finally(() => {
    globals.window = previousWindow;
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
  });
}

describe('useFileIO — onSave callback', () => {
  test('File > Save download invokes onSave with the saved bytes', async () => {
    const onSave = mock((_buffer: ArrayBuffer) => {});
    const { downloadCurrentDocument } = useFileIO(makeOptions({ onSave }));

    await withDownloadStubs(async (clicked) => {
      await downloadCurrentDocument();
      // The download itself still happens alongside the callback.
      expect(clicked).toEqual([{ href: 'blob:stub', download: 'quarterly.docx' }]);
    });

    expect(onSave).toHaveBeenCalledTimes(1);
    const buffer = onSave.mock.calls[0][0];
    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(buffer)).toEqual(SAVED_BYTES);
  });

  test('ref save() shares the same path and invokes onSave once', async () => {
    const onSave = mock((_buffer: ArrayBuffer) => {});
    const { save } = useFileIO(makeOptions({ onSave }));

    const buffer = await save();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(buffer!)).toEqual(SAVED_BYTES);
  });

  test('omitting onSave leaves save() unchanged', async () => {
    const { save } = useFileIO(makeOptions({ onSave: undefined }));

    const buffer = await save();

    expect(buffer).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(buffer!)).toEqual(SAVED_BYTES);
  });

  test('a serializer failure surfaces on error and skips onSave', async () => {
    const failure = new Error('serialize failed');
    const onSave = mock((_buffer: ArrayBuffer) => {});
    const emit = mock(() => {});
    const { save } = useFileIO(
      makeOptions({
        onSave,
        emit,
        saveBlob: mock(async () => {
          throw failure;
        }),
      })
    );

    const buffer = await save();

    expect(buffer).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith('error', failure);
  });
});
