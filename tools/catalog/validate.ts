// Everything `pnpm test:catalog` asks of the catalog files: the schema, then the rules that need more than a shape.
import { catalogFileId, type CatalogKind } from '../../src/shared/catalog/files.ts';
import {
  BASE_CATEGORY,
  type BenefitDefinition,
  type CardTemplate,
  type IsoDate,
  type Source,
  type SpendCategory,
} from '../../src/shared/domain/index.ts';
import { isIsoDate } from '../../src/shared/periods/dates.ts';
import { FILE_SCHEMAS } from './schema.ts';

type Report = (field: string, message: string) => void;
type Ids = Record<CatalogKind, Set<string>>;

/** The problems in `files`, keyed by path as `readCatalog` returns them. Each names its file and field. */
export function validateCatalog(
  files: Readonly<Record<string, unknown>>,
  today: IsoDate = new Date().toISOString().slice(0, 10),
): string[] {
  const problems: string[] = [];
  const ids: Ids = {
    cards: new Set(),
    protections: new Set(),
    loyalty: new Set(),
    currencies: new Set(),
    categories: new Set(),
  };
  const entries = Object.keys(files)
    .toSorted()
    .flatMap((path) => {
      const file = catalogFileId(path);
      if (file) ids[file.kind].add(file.id);
      return file ? [{ path, ...file }] : [];
    });

  const categories = new Map<string, SpendCategory>();
  for (const { path, kind, id } of entries) {
    const report: Report = (field, message) => problems.push(`${path}: ${field}: ${message}`);
    const parsed = FILE_SCHEMAS[kind].schema.safeParse(files[path]);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        report(issue.path.join('.') || '(file)', issue.message);
      continue;
    }
    if (parsed.data.id !== id) report('id', `must be "${id}", as the file's path says`);
    if (kind === 'cards') checkCard(parsed.data as CardTemplate, id, ids, today, report);
    if (kind === 'categories') categories.set(id, parsed.data as SpendCategory);
  }

  for (const [id, category] of categories) {
    const report: Report = (field, message) =>
      problems.push(`catalog/categories/${id}.json: ${field}: ${message}`);
    const { parentId } = category;
    if (parentId === undefined) continue;
    if (!ids.categories.has(parentId)) report('parentId', `no category "${parentId}"`);
    const seen = new Set([id]);
    let next: string | undefined = parentId;
    while (next !== undefined && !seen.has(next)) {
      seen.add(next);
      next = categories.get(next)?.parentId;
    }
    if (next === id) report('parentId', 'the chain of parents leads back here');
  }
  return problems;
}

function checkCard(card: CardTemplate, id: string, ids: Ids, today: IsoDate, report: Report) {
  const known = (kind: CatalogKind, ref: string, field: string) => {
    if (!ids[kind].has(ref)) report(field, `no "${ref}" under catalog/${kind}`);
  };
  const dateCheck = (value: IsoDate, field: string) => {
    if (!isIsoDate(value)) report(field, `"${value}" is not a real day`);
  };
  const rangeCheck = (
    { effectiveFrom: from, effectiveTo: to }: { effectiveFrom?: IsoDate; effectiveTo?: IsoDate },
    at: string,
  ) => {
    if (from !== undefined) dateCheck(from, `${at}.effectiveFrom`);
    if (to !== undefined) dateCheck(to, `${at}.effectiveTo`);
    if (from !== undefined && to !== undefined && from > to) {
      report(`${at}.effectiveTo`, 'is before effectiveFrom');
    }
  };
  const sourceCheck = (source: Source | undefined, field: string) => {
    if (!source) return;
    dateCheck(source.checkedOn, `${field}.checkedOn`);
    if (source.checkedOn > today) report(`${field}.checkedOn`, 'is in the future');
  };

  const folder = id.split('/')[0];
  if (card.issuerId !== folder) report('issuerId', `must be "${folder}", the folder's name`);

  const rateIds = new Set<string>();
  const rateId = (value: string, field: string) => {
    if (rateIds.has(value)) report(field, `"${value}" is used by another rate`);
    rateIds.add(value);
  };
  card.earningRates.forEach((rate, i) => {
    rateId(rate.id, `earningRates.${i}.id`);
    known('currencies', rate.currencyId, `earningRates.${i}.currencyId`);
    for (const ref of rate.categoryIds) known('categories', ref, `earningRates.${i}.categoryIds`);
    rangeCheck(rate, `earningRates.${i}`);
  });
  const base = card.earningRates.filter((r) => r.categoryIds.includes(BASE_CATEGORY)).length;
  if (base !== 1) {
    report('earningRates', `exactly one rate must have "${BASE_CATEGORY}", found ${base}`);
  }
  if (card.rotating) {
    rateId(card.rotating.id, 'rotating.id');
    known('currencies', card.rotating.currencyId, 'rotating.currencyId');
    for (const [key, quarter] of Object.entries(card.rotating.quarters)) {
      for (const ref of quarter.categoryIds) {
        known('categories', ref, `rotating.quarters.${key}.categoryIds`);
      }
    }
  }

  card.benefits.forEach((benefit, i) => {
    const at = `benefits.${i} (${benefit.id})`;
    const { frequency } = benefit;
    if ((benefit.everyYears !== undefined) !== (frequency === 'multi_year')) {
      report(`${at}.everyYears`, 'goes with "multi_year", and only with it');
    }
    if (benefit.monthlyValueCents !== undefined && frequency !== 'monthly') {
      report(`${at}.monthlyValueCents`, 'only with "monthly"');
    }
    rangeCheck(benefit, at);
    if (card.benefits.slice(0, i).some((other) => overlap(other, benefit))) {
      report(`${at}.effectiveFrom`, 'overlaps another version of the same id');
    }
    for (const ref of benefit.spendCategoryIds ?? []) {
      known('categories', ref, `${at}.spendCategoryIds`);
    }
    sourceCheck(benefit.source, `${at}.source`);
  });

  card.protections.forEach((p, i) => {
    known('protections', p.ruleId, `protections.${i}.ruleId`);
    sourceCheck(p.source, `protections.${i}.source`);
  });
  card.loyalty.forEach((l, i) => {
    known('loyalty', l.programId, `loyalty.${i}.programId`);
    sourceCheck(l.source, `loyalty.${i}.source`);
  });
  card.perks.forEach((perk, i) => {
    if (card.perks.findIndex((p) => p.id === perk.id) !== i) {
      report(`perks.${i}.id`, `"${perk.id}" is used by another perk`);
    }
    sourceCheck(perk.source, `perks.${i}.source`);
  });
  card.sources.forEach((s, i) => sourceCheck(s, `sources.${i}`));
}

/** Whether two versions of one benefit apply on the same day. An open end reaches for ever. */
function overlap(a: BenefitDefinition, b: BenefitDefinition): boolean {
  const from = (v: BenefitDefinition) => v.effectiveFrom ?? '0000-00-00';
  const to = (v: BenefitDefinition) => v.effectiveTo ?? '9999-99-99';
  return a.id === b.id && from(a) <= to(b) && from(b) <= to(a);
}
