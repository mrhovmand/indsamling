/* Indsamling – kategorier
 *
 * Det er den her liste, der bestemmer, hvad man bliver bedt om at lægge op.
 * Mappenavnet i zip-pakken er kategoriens id (fx "02_situationsplan").
 *   tekst:   true  = en note alene tæller som "klar" (bruges hvor teksten er selve indholdet)
 *   valgfri: true  = tæller ikke med i "x af y klar"
 *   felter:        = tekstfelter, der gemmes som projektinfo
 *   gruppe:        = hvilken overskrift kategorien står under på projektets forside (se GRUPPER)
 *   vigtig: true   = mærkes med stjerne: det er dem, man skal starte med
 * Rækkefølgen på skærmen styres af GRUPPER. Id'et (og dermed mappen i zip'en) ændres ikke.
 */
"use strict";
const KATEGORIER = [
  { id: "01_projektinfo", gruppe: "plads", vigtig: true, navn: "Projektinfo", tekst: true,
    hjaelp: "Skriv det, du ved. Felter du ikke kender, lader du bare stå tomme.",
    felter: [
      { id: "plads", navn: "Pladsens navn og etape", eks: "fx Stejlepladsen etape 2" },
      { id: "adresse", navn: "Adresse" },
      { id: "bygninger", navn: "Bygninger og opgange", eks: "fx K1, K3, I1", lang: true },
      { id: "raekkefoelge", navn: "Byggerækkefølge", eks: "Hvilken bygning først, og hvad så", lang: true },
      { id: "hold", navn: "Holdets navne", eks: "Dem, der skal bruge appen", lang: true },
      { id: "kontakter", navn: "Kontaktpersoner", eks: "Navn, rolle og telefon", lang: true },
    ] },
  { id: "02_situationsplan", gruppe: "oversigt", vigtig: true, navn: "Situationsplan",
    hjaelp: "Hele pladsen med bygninger og opgange. Kaldes også orienteringsplan. Den bliver til den klikbare oversigt på forsiden af appen." },
  { id: "03_kabelskabsplan", gruppe: "oversigt", navn: "Kabelskabsplan / terrænplan",
    hjaelp: "Kabelskabe og udvendige føringer." },
  { id: "04_el-etageplaner", gruppe: "el", vigtig: true, navn: "El-etageplaner",
    hjaelp: "El-planer pr. bygning eller opgang og pr. etage: stueplan, 1. sal og så videre. Det er dem, der sættes mål på lamper i." },
  { id: "05_el-boligtegninger", gruppe: "el", vigtig: true, navn: "El-boligtegninger",
    hjaelp: "El-tegning pr. bolig eller boligtype. De bruges til dåsekontrol pr. bolig." },
  { id: "06_boligliste", gruppe: "lister", navn: "Boligliste",
    hjaelp: "Lejlighedsfortegnelse med bolignumre, opgang, etage og boligtype. Gerne som Excel." },
  { id: "07_tavletegninger", gruppe: "el", vigtig: true, navn: "Tavletegninger",
    hjaelp: "Tavletegninger og gruppeskemaer pr. boligtype og for fællestavler." },
  { id: "08_diagrammer", gruppe: "el", navn: "Diagrammer",
    hjaelp: "Hovedledningsdiagram, udligningsdiagram og eventuelt føringsveje." },
  { id: "09_faellesrum", gruppe: "el", navn: "Fællesrum, teknikrum og erhverv",
    hjaelp: "Tegninger af de rum, der ikke er boliger." },
  { id: "10_signaturforklaring", gruppe: "lister", navn: "Signaturforklaring",
    hjaelp: "Signaturforklaring eller komponentliste: lampetyper, dåsetyper og symboler." },
  { id: "11_tegningsliste", gruppe: "lister", navn: "Tegningsliste",
    hjaelp: "Tegnings- eller revisionsliste, så det er tydeligt, hvilke revisioner der gælder." },
  { id: "12_beskrivelse", gruppe: "lister", navn: "Beskrivelse og materialeliste",
    hjaelp: "Arbejdsbeskrivelse og materialeliste, hvis de findes." },
  { id: "13_tidsplan", gruppe: "plads", navn: "Tidsplan",
    hjaelp: "Den gældende tidsplan for pladsen." },
  { id: "14_dalux", gruppe: "plads", navn: "Dalux", tekst: true,
    hjaelp: "Hvordan afvigelser skal oprettes i Dalux: overskrifter og felter. Skriv det i noten, eller læg et skærmbillede op." },
  { id: "15_andet", gruppe: "andet", navn: "Andet", valgfri: true,
    hjaelp: "Alt det, der ikke passer i de andre kategorier." },
];
const GRUPPER = [
  { id: "plads", navn: "Om pladsen" },
  { id: "oversigt", navn: "Oversigtstegninger" },
  { id: "el", navn: "El-tegninger" },
  { id: "lister", navn: "Lister og beskrivelser" },
  { id: "andet", navn: "Andet" },
];
const KAT = Object.fromEntries(KATEGORIER.map((k) => [k.id, k]));
