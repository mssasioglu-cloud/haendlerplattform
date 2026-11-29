import { site } from "@/config/site";
import { DraftBanner } from "@/components/DraftBanner";

export const metadata = { title: "Impressum" };

export default function Impressum() {
  const c = site.company;
  return (
    <div className="prose-legal mx-auto max-w-3xl px-4 py-12">
      <h1 className="h1 mb-4">Impressum</h1>
      <DraftBanner />
      <p>{site.name} ist ein Angebot von:</p>
      <h2>Angaben gemäß § 5 DDG</h2>
      <p data-testid="company">{c.name}<br />Inhaber: {c.represented}<br />{c.street}<br />{c.city}</p>
      <h2>Kontakt</h2>
      <p>Telefon: {c.phone}<br />E-Mail: {site.supportEmail}</p>
      {c.register && (<><h2>Registereintrag</h2><p>{c.register}</p></>)}
      {c.vatId && (<><h2>Umsatzsteuer-ID</h2><p>Umsatzsteuer-Identifikationsnummer gemäß § 27a UStG: {c.vatId}</p></>)}
      {site.smallBusiness && (
        <>
          <h2>Umsatzsteuer</h2>
          <p>Kleinunternehmer im Sinne von § 19 UStG. Es wird keine Umsatzsteuer berechnet.</p>
        </>
      )}
      <h2>Verantwortlich für den Inhalt</h2>
      <p>{c.represented}, Anschrift wie oben</p>
      <h2>Hinweis zur Plattform</h2>
      <p>
        {site.name} richtet sich ausschließlich an Unternehmer im Sinne des § 14 BGB. Die Plattform vermittelt
        lediglich den Kontakt zwischen Händlern und wird nicht Partei der zwischen ihnen geschlossenen Kaufverträge.
      </p>
      <h2>Verbraucherstreitbeilegung</h2>
      <p>
        Wir sind nicht bereit und nicht verpflichtet, an Streitbeilegungsverfahren vor einer
        Verbraucherschlichtungsstelle teilzunehmen. Die Plattform richtet sich ausschließlich an Unternehmer.
      </p>
    </div>
  );
}
