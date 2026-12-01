// Name normalizers. Shared by ingestion and (later) the rules engine so both sides compare the same way.

/** Vendor name key: lowercase, & -> and, punctuation -> space. Suffixes like Inc/Co are NOT stripped,
 *  so two different companies never collapse into one by accident. */
export function normalizeVendorName(raw: string): string {
  return raw.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()
}

// Words that only say "this is an association". Dropped so "Palm Vista Villas HOA" == "Palm Vista Villas".
const GENERIC_ASSOCIATION_WORDS = new Set([
  'hoa', 'homeowners', 'owners', 'community', 'comm', 'association', 'assn', 'assoc', 'inc',
])

/** Association key: the distinctive part of the name. "Harbor Lights Homeowners Assn" -> "harbor lights". */
export function normalizeAssociationName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ')
    .filter((w) => w && !GENERIC_ASSOCIATION_WORDS.has(w)).join(' ')
}
