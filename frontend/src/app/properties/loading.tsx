import { PropertyGridSkeleton, SignatureLoader, SiteFooter, SiteHeader } from "@/components/site";

export default function PropertiesLoading() {
  return <>
    <SiteHeader active="properties" />
    <main className="properties-page" aria-busy="true">
      <div className="properties-loading-head">
        <SignatureLoader />
      </div>
      <div className="properties-layout">
        <aside className="filter-skeleton" aria-hidden="true">
          <div />
          <div />
          <div />
          <div />
          <div />
        </aside>
        <section className="properties-results" aria-label="Loading property results">
          <div className="results-heading-row">
            <div>
              <p className="eyebrow">The Prime Haven collection</p>
              <h2>Available <em>properties</em>
              </h2>
            </div>
          </div>
          <PropertyGridSkeleton />
        </section>
      </div>
    </main>
    <SiteFooter />
  </>;
}
