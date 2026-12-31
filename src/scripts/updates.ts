import type { ui, Lang } from "../i18n/ui";

type Copy = (typeof ui)[Lang]["updates"];
type Localized = Record<Lang, string>;

interface Release {
  channel: "beta" | "app-store";
  version: string;
  /** ISO day. Absent for an App Store version that is not out yet. */
  date?: string;
  platforms: ("ios" | "macos")[];
  highlights: { title: Localized; text: Localized }[];
}

export async function renderUpdates() {
  const root = document.querySelector<HTMLElement>("#updates");
  if (!root) return;

  const lang = root.dataset.lang as Lang;
  const copy = JSON.parse(root.dataset.copy!) as Copy;

  try {
    const response = await fetch("/data/updates.json");
    // Not published on the beta-test branch yet.
    if (response.status === 404) return showMessage(root, copy.empty);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const releases = (await response.json()) as Release[];
    const store = releases.filter((r) => r.channel === "app-store" && r.date);
    const beta = releases.filter((r) => r.channel === "beta");
    if (!store.length && !beta.length) return showMessage(root, copy.empty);

    const releasedVersions = new Set(store.map((r) => r.version));
    const sections = [
      store.length &&
        section(copy.storeTitle, copy.storeIntro, store.map((r) =>
          card(r, `${copy.version} ${r.version}`, [day(r, lang), devices(r, copy)], null, lang))),
      beta.length &&
        section(copy.betaTitle, copy.betaIntro, beta.map((r) => {
          // Every beta shares a version number, so its date is what names it.
          const waiting = !releasedVersions.has(r.version);
          return card(r, day(r, lang), [`${copy.version} ${r.version}`, devices(r, copy)],
            { label: waiting ? copy.inTesting : copy.sentToTesters, waiting }, lang);
        })),
    ];
    root.replaceChildren(...sections.filter((s): s is HTMLElement => Boolean(s)));
  } catch (error) {
    console.error("updates:", error);
    showMessage(root, copy.failed);
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function showMessage(root: HTMLElement, message: string) {
  const paragraph = element("p", "", message);
  paragraph.setAttribute("role", "status");
  root.replaceChildren(paragraph);
}

function section(title: string, intro: string, cards: HTMLElement[]) {
  return element("section", "mt-14 first:mt-0",
    element("h2", "font-serif text-3xl font-medium text-ink-900 mb-2", title),
    element("p", "", intro),
    ...cards);
}

function card(
  release: Release,
  heading: string,
  details: string[],
  status: { label: string; waiting: boolean } | null,
  lang: Lang,
) {
  const article = element("article", "mt-8 pt-6 border-t border-clay-100",
    element("h3", "font-serif text-2xl font-medium text-ink-900 mb-1", heading),
    element("p", "text-base text-ink-500 mb-4", details.filter(Boolean).join(" · ")));

  // Said in words, never by colour alone.
  if (status) {
    article.append(element("p", status.waiting
      ? "inline-block mb-4 rounded-md border-2 border-clay-400 px-3 py-1 text-base font-semibold text-clay-500"
      : "mb-4 text-base text-ink-500", status.label));
  }

  article.append(element("ul", "space-y-4", ...release.highlights.map((h) =>
    element("li", "",
      element("strong", "block font-semibold text-ink-900", h.title[lang]),
      h.text[lang]))));
  return article;
}

function day(release: Release, lang: Lang) {
  if (!release.date) return "";
  // UTC on both sides, or the day slips west of Greenwich.
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(`${release.date}T00:00:00Z`));
}

function devices(release: Release, copy: Copy) {
  return release.platforms.map((p) => copy.devices[p]).join(", ");
}
