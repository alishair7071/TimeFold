/**
 * Version of every message format defined in this package.
 *
 * It is stamped on every capture event (not only a handshake) so that a core
 * reading a stream from a mismatched capture binary rejects the very first line
 * instead of silently misparsing for hours. Bump it on any breaking change to a
 * schema here; additive, optional fields do not need a bump.
 */
export const PROTOCOL_VERSION = 1;
