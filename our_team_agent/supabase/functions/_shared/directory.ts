// Directory and listing detection for discovery results (T05). The permission plan's Never list says
// Gambit never reads directories; the fixed blocklist in safeFetch.ts names the big ones, and this catches
// the smaller listing and data sites a search can still return (for example "San Luis Obispo outpatient
// clinics" on a nonprofit-data site). A result flagged here is dropped before research, so the sweep
// moves on to the next search result instead of spending a business slot on a listing.

// Listing, aggregator and data sites seen in search results for local businesses.
export const DIRECTORY_DOMAINS = [
  "causeiq.com", "freedentalcare.us", "opencare.com", "1800dentist.com", "dentists.com", "dentistry.com",
  "dentalplans.com", "carecredit.com", "webmd.com", "sharecare.com", "doximity.com", "npiprofile.com",
  "npino.com", "npidb.org", "hipaaspace.com", "ratemds.com", "wellness.com", "usnews.com", "castleconnolly.com",
  "findatopdoc.com", "doctor.com", "md.com", "bettervet.com", "vetratingz.com", "bringfido.com", "petmd.com",
  "threebestrated.com", "bestprosintown.com", "topratedlocal.com", "brownbook.net", "hotfrog.com",
  "cylex.us.com", "merchantcircle.com", "showmelocal.com", "yellowbook.com", "ezlocal.com", "spoke.com",
  "buzzfile.com", "allbiz.com", "mapcarta.com", "waze.com", "loc8nearme.com", "chamberofcommerce.org",
  "visitslo.com", "slochamber.org", "groupon.com", "nextdoor.co.uk", "tuugo.us", "n49.com", "storeboard.com",
];

const PATH_LISTING = /(^|\/)(directory|directories|listings?|lists?|near-me|search|category|categories|find-an?-[a-z-]+|top-\d+[a-z-]*|best-[a-z-]+)(\/|$|\?|\.)/i;
const TITLE_LISTING = /\b(directory|list of|top \d+|\d+ best)\b/i;
const GENERIC_PLURAL = /\b(clinics|dentists|dental offices|doctors|physicians|hospitals|providers|companies|businesses|services|veterinarians|vets|plumbers|contractors|agencies|firms|practices|offices|centers|centres|therapists)$/i;

function hostMatches(host: string, list: string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return list.some((d) => h === d || h.endsWith("." + d));
}

/**
 * Why a search result looks like a directory or listing rather than one business's own website, or "".
 * `name` is the business name taken from the title; `city` is the sweep's city.
 */
export function directoryReason(url: string, title: string, name: string, city: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "";
  }
  if (hostMatches(u.hostname, DIRECTORY_DOMAINS)) return `${u.hostname} is a listing or data site`;
  if (PATH_LISTING.test(u.pathname)) return `the page ${u.pathname} is a listing`;
  if (TITLE_LISTING.test(title)) return `the title "${title.slice(0, 80)}" describes a listing`;
  // "San Luis Obispo outpatient clinics": a city plus a plural category, with no business name.
  const town = city.split(",")[0].trim().toLowerCase();
  const n = name.trim().toLowerCase();
  if (town && n.includes(town) && GENERIC_PLURAL.test(n)) return `"${name.slice(0, 80)}" names a category in a city, not one business`;
  return "";
}
