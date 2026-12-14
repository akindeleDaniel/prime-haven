import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { PropertyGrid, SiteFooter, SiteHeader } from "@/components/site";
import { AutoFilterForm } from "@/components/auto-filter-form";
import { fetchDiscovery } from "@/lib/server/discovery";

export const metadata: Metadata = {
  title: "Properties for Sale and Rent in Nigeria",
  description: "Search considered homes across Nigeria. Filter by location, property type, price, rooms and amenities. Concept project: listings are fictional.",
  alternates: { canonical: "/properties" },
  openGraph: {
    title: "Properties for Sale and Rent in Nigeria | Prime Haven Properties",
    description: "Search considered homes across Nigeria. Concept project: listings are fictional.",
    type: "website",
    url: "/properties",
  },
  twitter: {
    card: "summary_large_image",
    title: "Properties for Sale and Rent in Nigeria | Prime Haven Properties",
    description: "Search considered homes across Nigeria. Concept project: listings are fictional.",
  },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type Card = Parameters<typeof PropertyGrid>[0]["properties"][number];

type SearchResult = {
  data: Card[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
};

type Amenity = {
  id: string;
  name: string;
  isActive: boolean;
};

type AmenityResult = {
  data: Amenity[];
  unavailable: boolean;
};

type CollectionState = {
  kind: "ok";
  result: SearchResult;
} | {
  kind: "error";
};

const searchKeys = ["page", "purpose", "state", "location", "propertyType", "minPriceNaira", "maxPriceNaira", "minBedrooms", "minBathrooms", "amenityId", "q", "verifiedOnly", "sort"] as const;

const states = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
];

const types = [
  ["HOUSE", "House"], ["APARTMENT_FLAT", "Apartment / Flat"], ["DUPLEX", "Duplex"], ["TERRACE", "Terrace"], ["LAND", "Land"], ["COMMERCIAL", "Commercial"], ["OFFICE", "Office"], ["SHOP", "Shop"],
];

const labelFor = (key: string, value: string) => {
  if (key === "purpose")
    return value === "FOR_SALE" ? "For sale" : "For rent";
  if (key === "propertyType")
    return types.find(([code]) => code === value)?.[1] ?? value;
  if (key === "verifiedOnly")
    return "Verified only";
  if (key === "minBedrooms")
    return `${value}+ bedrooms`;
  if (key === "minBathrooms")
    return `${value}+ bathrooms`;
  if (key === "minPriceNaira")
    return `From NGN ${Number(value).toLocaleString("en-NG")}`;
  if (key === "maxPriceNaira")
    return `Up to NGN ${Number(value).toLocaleString("en-NG")}`;
  if (key === "q")
    return `Keyword: ${value}`;
  return value;
};

function queryFrom(search: Record<string, string | string[] | undefined>) {
  const query = new URLSearchParams({ page: "1", pageSize: "12", sort: "newest" });
  for (const key of searchKeys) {
    const values = search[key];
    if (typeof values === "string" && values.trim())
      query.set(key, values.trim());
    else if (Array.isArray(values))
      values.filter(value => value.trim()).forEach(value => query.append(key, value.trim()));
  }
  query.set("pageSize", "12");
  return query;
}

async function getSearch(query: URLSearchParams): Promise<CollectionState> {
  try {
    const response = await fetchDiscovery("search", query);
    if (!response.ok)
      return { kind: "error" };
    const payload: SearchResult = await response.json();
    return { kind: "ok", result: payload };
  } catch {
    return { kind: "error" };
  }
}

async function getAmenities(): Promise<AmenityResult> {
  try {
    const response = await fetchDiscovery("amenities", new URLSearchParams({ page: "1", pageSize: "50" }));
    if (!response.ok)
      return { data: [], unavailable: true };
    const payload = await response.json() as {
      data: Amenity[];
    };
    return { data: payload.data, unavailable: false };
  } catch {
    return { data: [], unavailable: true };
  }
}

function urlFor(query: URLSearchParams, changes: {
  page?: number;
  remove?: string;
}) {
  const next = new URLSearchParams(query);
  if (changes.remove)
    next.delete(changes.remove);
  next.set("pageSize", "12");
  if (changes.page)
    next.set("page", String(changes.page));
  else if (changes.remove)
    next.set("page", "1");
  return `/properties?${next.toString()}`;
}

function SearchFilters({ query, amenities, amenitiesUnavailable }: {
  query: URLSearchParams;
  amenities: Amenity[];
  amenitiesUnavailable: boolean;
}) {
  const value = (key: string) => query.get(key) ?? "";
  const checkedIds = query.getAll("amenityId");
  return <AutoFilterForm action="/properties" query={query.toString()} className="listing-filter-form" id="property-filters">
    <input type="hidden" name="page" value="1" />
    <input type="hidden" name="pageSize" value="12" />
    <details className="listing-filters" open>
      <summary>
        <span>Refine your search</span>
        <span className="filter-summary-mark" aria-hidden="true">+</span>
      </summary>
      <div className="filter-content">
        <label className="filter-field">
          <span>Keyword</span>
          <input type="search" name="q" maxLength={120} defaultValue={value("q")} placeholder="Title, area or detail" />
        </label>
        <label className="filter-field">
          <span>Looking to</span>
          <select name="purpose" defaultValue={value("purpose")}>
            <option value="">Buy or rent</option>
            <option value="FOR_SALE">For sale</option>
            <option value="FOR_RENT">For rent</option>
          </select>
        </label>
        <label className="filter-field">
          <span>State</span>
          <select name="state" defaultValue={value("state")}>
            <option value="">All states</option>
            {states.map(state => <option key={state} value={state}>
              {state}
            </option>)}
          </select>
        </label>
        <label className="filter-field">
          <span>City or neighbourhood</span>
          <input type="search" name="location" maxLength={120} defaultValue={value("location")} placeholder="e.g. Ikoyi, Lagos" />
        </label>
        <label className="filter-field">
          <span>Property type</span>
          <select name="propertyType" defaultValue={value("propertyType")}>
            <option value="">Any type</option>
            {types.map(([code, label]) => <option key={code} value={code}>
              {label}
            </option>)}
          </select>
        </label>
        <fieldset className="filter-price">
          <legend>Price in naira</legend>
          <label>
            <span className="sr-only">Minimum price</span>
            <input
          name="minPriceNaira"
          inputMode="numeric"
          pattern="[1-9][0-9]{0,18}"
          maxLength={19}
          defaultValue={value("minPriceNaira")}
          placeholder="Minimum"
         />
          </label>
          <label>
            <span className="sr-only">Maximum price</span>
            <input
          name="maxPriceNaira"
          inputMode="numeric"
          pattern="[1-9][0-9]{0,18}"
          maxLength={19}
          defaultValue={value("maxPriceNaira")}
          placeholder="Maximum"
         />
          </label>
        </fieldset>
        <label className="filter-field">
          <span>Minimum bedrooms</span>
          <select name="minBedrooms" defaultValue={value("minBedrooms")}>
            <option value="">Any</option>
            {Array.from({ length: 21 }, (_, number) => <option key={number} value={number}>
              {number === 0 ? "Studio or more" : `${number}+`}
            </option>)}
          </select>
        </label>
        <label className="filter-field">
          <span>Minimum bathrooms</span>
          <select name="minBathrooms" defaultValue={value("minBathrooms")}>
            <option value="">Any</option>
            {Array.from({ length: 21 }, (_, number) => <option key={number} value={number}>
              {number}+</option>)}
          </select>
        </label>
        <label className="verified-filter">
          <input type="checkbox" name="verifiedOnly" value="true" defaultChecked={value("verifiedOnly") === "true"} />
          <span>Verified listings only</span>
        </label>
        {amenities.length > 0 && <fieldset className="amenity-filter">
          <legend>Amenities <small>All selected amenities must match</small>
          </legend>
          <div>
            {amenities.map(amenity => <label key={amenity.id}>
              <input type="checkbox" name="amenityId" value={amenity.id} defaultChecked={checkedIds.includes(amenity.id)} />
              <span>
                {amenity.name}
              </span>
            </label>)}
          </div>
        </fieldset>}
        {amenitiesUnavailable && <p className="amenities-unavailable" role="status">Amenity filters are temporarily unavailable. Other search filters remain available.</p>}
        <label className="filter-field">
          <span>Sort by</span>
          <select name="sort" defaultValue={value("sort") || "newest"}>
            <option value="newest">Newest</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
        </label>
        <div className="filter-actions">
          {Array.from(query.entries()).some(([key, value]) => !["page", "pageSize"].includes(key) && !(key === "sort" && value === "newest"))
            ? <Link className="filter-reset" href="/properties">Clear all</Link>
            : <button className="filter-reset" type="button" disabled>Clear all</button>}
        </div>
      </div>
    </details>
  </AutoFilterForm>;
}

function ActiveFilters({ query, amenities }: {
  query: URLSearchParams;
  amenities: Amenity[];
}) {
  const chips: {
    key: string;
    label: string;
  }[] = [];
  for (const key of searchKeys) {
    if (["page", "sort", "amenityId"].includes(key))
      continue;
    const item = query.get(key);
    if (item)
      chips.push({ key, label: labelFor(key, item) });
  }
  const ids = query.getAll("amenityId");
  if (ids.length)
    chips.push({ key: "amenityId", label: ids.map(id => amenities.find(amenity => amenity.id === id)?.name).filter(Boolean).join(", ") || `${ids.length} amenities` });
  if (!chips.length)
    return null;
  return <div className="active-filters" aria-label="Active filters">
    <span>Filtering by</span>
    {chips.map((chip, index) => <Link key={`${chip.key}-${index}`} href={urlFor(query, { remove: chip.key })} className="active-filter-chip">
      {chip.label}
      <span aria-hidden="true">&times;</span>
      <span className="sr-only"> remove filter</span>
    </Link>)}
    <Link className="clear-active-filters" href="/properties">Clear all</Link>
  </div>;
}

function Pagination({ query, page, totalPages }: {
  query: URLSearchParams;
  page: number;
  totalPages: number;
}) {
  if (totalPages <= 1)
    return null;
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  return <nav className="listing-pagination" aria-label="Property results pages">
    {page > 1 ? <Link href={urlFor(query, { page: page - 1 })} rel="prev">Previous</Link> : <span aria-disabled="true">Previous</span>}
    <div>
      {Array.from({ length: end - start + 1 }, (_, index) => start + index).map(number => number === page ? <span key={number} aria-current="page">
        {number}
      </span> : <Link key={number} href={urlFor(query, { page: number })}>
        {number}
      </Link>)}
    </div>
    {page < totalPages ? <Link href={urlFor(query, { page: page + 1 })} rel="next">Next</Link> : <span aria-disabled="true">Next</span>}
  </nav>;
}

function ResultContent({ state, query }: {
  state: CollectionState;
  query: URLSearchParams;
}) {
  if (state.kind === "error")
    return <div className="listing-state listing-error" role="alert">
      <p className="eyebrow">A moment, please</p>
      <h2>Collection unavailable</h2>
      <p>Listings could not be loaded. Please try again.</p>
      <Link className="filter-apply retry-listings" href={urlFor(query, {})}>Try again <span aria-hidden="true">&#8599;</span>
      </Link>
    </div>;
  const { data, pagination } = state.result;
  if (!data.length)
    return <div className="listing-state" role="status">
      <p className="eyebrow">A more considered search</p>
      <h2>No properties found</h2>
      <p>There are no published properties matching these filters. Try adjusting your search or clear the filters.</p>
      <Link className="filter-apply retry-listings" href="/properties">Clear all filters <span aria-hidden="true">&#8599;</span>
      </Link>
    </div>;
  const first = (pagination.page - 1) * pagination.pageSize + 1;
  const last = Math.min(first + data.length - 1, pagination.total);
  return <>
    <p className="listing-result-count" role="status">Showing <strong>
        {first}&#8211;{last}
      </strong> of <strong>
        {pagination.total}
      </strong> properties</p>
    <PropertyGrid properties={data} />
    <Pagination query={query} page={pagination.page} totalPages={pagination.totalPages} />
  </>;
}

export default async function PropertiesPage({ searchParams }: {
  searchParams: SearchParams;
}) {
  await connection();
  const search = await searchParams;
  const query = queryFrom(search);
  const [collection, amenityResult] = await Promise.all([getSearch(query), getAmenities()]);
  const amenities = amenityResult.data;
  const hasActiveFilters = Array.from(query.keys()).some(key => !["page", "pageSize", "sort"].includes(key));
  return <>
    <SiteHeader active="properties" />
    <main className="properties-page" id="main-content">
      <header className="properties-heading">
        <div>
          <p className="eyebrow">The Prime Haven collection</p>
          <h1>Find a place<br />to call <em>home.</em>
          </h1>
          <p className="properties-intro">Explore considered homes by location, budget and the details that make them yours.</p>
        </div>
        <div className="properties-heading-aside">
          <span className="properties-index">01 / THE COLLECTION</span>
          <span className="properties-mark" aria-hidden="true">
            <svg viewBox="0 0 44 48" fill="none">
              <use href="/brand-mark.svg#prime-haven-mark" />
            </svg>
          </span>
        </div>
      </header>
      <div className="properties-layout">
        <aside className="properties-sidebar" aria-label="Search and filter properties">
          <SearchFilters query={query} amenities={amenities} amenitiesUnavailable={amenityResult.unavailable} />
        </aside>
        <section className="properties-results" aria-labelledby="results-heading">
          <div className="results-heading-row">
            <div>
              <p className="eyebrow">Considered homes</p>
              <h2 id="results-heading">Available <em>properties</em>
              </h2>
            </div>
            <Link className="results-search-link" href="/#discover">Start on the homepage <span aria-hidden="true">&#8599;</span>
            </Link>
          </div>
          {hasActiveFilters && <ActiveFilters query={query} amenities={amenities} />}
          <ResultContent state={collection} query={query} />
        </section>
      </div>
      <p className="properties-notice">Concept project: listings are fictional</p>
    </main>
    <SiteFooter />
  </>;
}
