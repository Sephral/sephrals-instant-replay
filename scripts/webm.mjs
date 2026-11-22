/**
 * Browsers write live recordings (MediaRecorder) as WebM files without a duration. Players then show no length and
 * cannot seek. This adds the missing Duration element to the Info block of such a file. Pure byte work, so the unit
 * tests can run it. A file it does not understand comes back unchanged.
 */

const ID_SEGMENT = 0x18538067;
const ID_INFO = 0x1549A966;
const ID_DURATION = 0x4489;
const ID_TIMECODE_SCALE = 0x2AD7B1;
const ID_CLUSTER = 0x1F43B675;

/**
 * Read an element id (its length marker bits stay).
 * @param {Uint8Array} bytes
 * @param {number} pos
 * @returns {{id: number, length: number}|null}
 */
function readId(bytes, pos) {
  const first = bytes[pos];
  if ( !first ) return null;
  const length = Math.clz32(first) - 24 + 1;
  if ( (length > 4) || (pos + length > bytes.length) ) return null;
  let id = 0;
  for ( let i = 0; i < length; i++ ) id = (id * 256) + bytes[pos + i];
  return {id, length};
}

/**
 * Read an element size. `unknown` is true for the reserved all ones size of live recordings.
 * @param {Uint8Array} bytes
 * @param {number} pos
 * @returns {{size: number, length: number, unknown: boolean}|null}
 */
function readSize(bytes, pos) {
  const first = bytes[pos];
  if ( !first ) return null;
  const length = Math.clz32(first) - 24 + 1;
  if ( (length > 8) || (pos + length > bytes.length) ) return null;
  const mask = (1 << (8 - length)) - 1;
  let size = first & mask;
  let allOnes = size === mask;
  for ( let i = 1; i < length; i++ ) {
    size = (size * 256) + bytes[pos + i];
    if ( bytes[pos + i] !== 0xFF ) allOnes = false;
  }
  return {size, length, unknown: allOnes};
}

/**
 * Encode an element size with the shortest width.
 * @param {number} size
 * @returns {Uint8Array}
 */
export function encodeSize(size) {
  for ( let length = 1; length <= 8; length++ ) {
    if ( size < (2 ** (7 * length)) - 1 ) {
      const out = new Uint8Array(length);
      let rest = size;
      for ( let i = length - 1; i >= 0; i-- ) {
        out[i] = rest % 256;
        rest = Math.floor(rest / 256);
      }
      out[0] |= 1 << (8 - length);
      return out;
    }
  }
  throw new Error("size too large");
}

/**
 * Add the duration to a WebM recording.
 * @param {Uint8Array} bytes
 * @param {number} durationMs
 * @returns {Uint8Array}   A new array, or the same one when nothing could be added
 */
export function injectDuration(bytes, durationMs) {
  try {
    let pos = 0;
    const header = readId(bytes, pos);
    if ( !header || (header.id !== 0x1A45DFA3) ) return bytes;
    const headerSize = readSize(bytes, pos + header.length);
    if ( !headerSize || headerSize.unknown ) return bytes;
    pos += header.length + headerSize.length + headerSize.size;
    const segment = readId(bytes, pos);
    if ( !segment || (segment.id !== ID_SEGMENT) ) return bytes;
    const segmentSize = readSize(bytes, pos + segment.length);
    if ( !segmentSize ) return bytes;
    const segmentStart = pos;
    const segmentBody = pos + segment.length + segmentSize.length;
    pos = segmentBody;
    // Walk the children of the segment until the Info block
    while ( pos < bytes.length ) {
      const child = readId(bytes, pos);
      if ( !child || (child.id === ID_CLUSTER) ) return bytes;
      const size = readSize(bytes, pos + child.length);
      if ( !size || size.unknown ) return bytes;
      const bodyStart = pos + child.length + size.length;
      if ( child.id === ID_INFO ) {
        return withDuration(bytes, {segmentStart, segmentIdLength: segment.length, segmentSize, segmentBody, infoStart: pos,
          infoIdLength: child.length, infoSize: size, bodyStart}, durationMs);
      }
      pos = bodyStart + size.size;
    }
  } catch {
    // fall through
  }
  return bytes;
}

/**
 * Build the new file.
 * @param {Uint8Array} bytes
 * @param {object} at
 * @param {number} durationMs
 * @returns {Uint8Array}
 */
function withDuration(bytes, at, durationMs) {
  const bodyEnd = at.bodyStart + at.infoSize.size;
  // Look for a timecode scale and an existing duration inside Info
  let scale = 1_000_000;
  let p = at.bodyStart;
  while ( p < bodyEnd ) {
    const id = readId(bytes, p);
    if ( !id ) return bytes;
    const size = readSize(bytes, p + id.length);
    if ( !size ) return bytes;
    const start = p + id.length + size.length;
    if ( id.id === ID_DURATION ) return bytes;
    if ( id.id === ID_TIMECODE_SCALE ) {
      let value = 0;
      for ( let i = 0; i < size.size; i++ ) value = (value * 256) + bytes[start + i];
      if ( value > 0 ) scale = value;
    }
    p = start + size.size;
  }
  const element = new Uint8Array(11);
  element[0] = 0x44;
  element[1] = 0x89;
  element[2] = 0x88;
  new DataView(element.buffer).setFloat64(3, (durationMs * 1_000_000) / scale, false);
  const infoSize = encodeSize(at.infoSize.size + element.length);
  const grew = element.length + (infoSize.length - at.infoSize.length);
  const parts = [];
  if ( !at.segmentSize.unknown ) {
    parts.push(bytes.subarray(0, at.segmentStart + at.segmentIdLength), encodeSize(at.segmentSize.size + grew),
      bytes.subarray(at.segmentBody, at.infoStart));
  }
  else parts.push(bytes.subarray(0, at.infoStart));
  parts.push(bytes.subarray(at.infoStart, at.infoStart + at.infoIdLength), infoSize,
    bytes.subarray(at.bodyStart, bodyEnd), element, bytes.subarray(bodyEnd));
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for ( const part of parts ) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * Read the duration of a WebM file in ms (for tests and checks). Null when there is none.
 * @param {Uint8Array} bytes
 * @returns {number|null}
 */
export function readDuration(bytes) {
  const needle = [0x44, 0x89, 0x88];
  for ( let i = 0; i < Math.min(bytes.length - 11, 4096); i++ ) {
    if ( needle.every((b, k) => bytes[i + k] === b) ) {
      return new DataView(bytes.buffer, bytes.byteOffset + i + 3, 8).getFloat64(0, false);
    }
  }
  return null;
}
