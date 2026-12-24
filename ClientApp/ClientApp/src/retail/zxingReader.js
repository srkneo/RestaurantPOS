// SCAN2: the part of @zxing/library that reads shop barcodes, for browsers without a reader of their own (iPhone, Windows).
// It is loaded only when somebody opens the camera there.
import {
  BarcodeFormat, BinaryBitmap, DecodeHintType, HTMLCanvasElementLuminanceSource, HybridBinarizer, MultiFormatReader,
} from '@zxing/library';

export function zxingReader() {
  const reader = new MultiFormatReader();
  reader.setHints(new Map([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39]],
    [DecodeHintType.TRY_HARDER, true],
  ]));
  return (canvas) => {
    try {
      return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(canvas)))).getText();
    } catch {
      return null; // no barcode in this picture
    }
  };
}
