import { describe, expect, it } from 'vitest';
import { STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS } from 'twenty-sdk/define';

import {
  COMMERCIAL_HYPOTHESIS_FIELD_IDS,
  COMPANY_REVERSE_FIELD_IDS,
  OPPORTUNITY_REVERSE_FIELD_IDS,
  OUTBOUND_EMAIL_FIELD_IDS,
  PERSON_REVERSE_FIELD_IDS,
} from 'src/constants/field-universal-identifiers';
import { NAVIGATION_MENU_ITEM_IDS, OUTBOX_VIEW_IDS } from 'src/constants/layout-universal-identifiers';
import {
  COMMERCIAL_HYPOTHESIS_OBJECT_UNIVERSAL_IDENTIFIER,
  OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
} from 'src/constants/object-universal-identifiers';
import outboundEmailsOnCompany from 'src/fields/outbound-emails-on-company.field';
import outboundEmailsOnOpportunity from 'src/fields/outbound-emails-on-opportunity.field';
import outboundEmailsOnPerson from 'src/fields/outbound-emails-on-person.field';
import outboxMenuItem from 'src/navigation-menu-items/outbox.navigation-menu-item';
import hypothesisObject from 'src/objects/commercial-hypothesis.object';
import outboundEmailObject from 'src/objects/outbound-email.object';
import outboxView, { OUTBOX_STATUSES } from 'src/views/outbox.view';

type Field = {
  name: string;
  type: string;
  universalIdentifier: string;
  defaultValue?: unknown;
  options?: { value: string; label: string }[];
  universalSettings?: Record<string, unknown>;
  relationTargetObjectMetadataUniversalIdentifier?: string;
  relationTargetFieldMetadataUniversalIdentifier?: string;
};

const fieldsOf = (o: { config: { fields: unknown[] } }) => o.config.fields as Field[];
const fieldOf = (o: { config: { fields: unknown[] } }, name: string) => {
  const f = fieldsOf(o).find((x) => x.name === name);
  if (!f) throw new Error(`missing field ${name}`);
  return f;
};

describe('outboundEmail object (tanda 26, bandeja de salida)', () => {
  it('builds a valid custom object with the contract names', () => {
    expect(outboundEmailObject.errors).toEqual([]);
    expect(outboundEmailObject.success).toBe(true);
    const o = outboundEmailObject.config;
    expect(o.universalIdentifier).toBe(OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER);
    expect(o.nameSingular).toBe('outboundEmail');
    expect(o.namePlural).toBe('outboundEmails');
    expect(o.labelSingular).toBe('Correo saliente');
    expect(o.labelPlural).toBe('Bandeja de salida');
    expect(o.labelIdentifierFieldMetadataUniversalIdentifier).toBe(OUTBOUND_EMAIL_FIELD_IDS.name);
    expect(fieldsOf(outboundEmailObject).map((f) => f.name).sort()).toEqual(
      ['commercialHypothesis', 'company', 'emailBody', 'emailSubject', 'emailTo', 'inReplyTo', 'kind', 'name', 'opportunity', 'person', 'sentAt', 'status', 'tenantId'].sort(),
    );
    // Every field id comes from the constants (stable across builds).
    expect(new Set(fieldsOf(outboundEmailObject).map((f) => f.universalIdentifier))).toEqual(new Set(Object.values(OUTBOUND_EMAIL_FIELD_IDS)));
  });

  it('kind and status have exactly the values the runtime writes; status defaults to DRAFT', () => {
    expect(fieldOf(outboundEmailObject, 'kind').options?.map((o) => [o.value, o.label])).toEqual([
      ['FOLLOW_UP', 'Seguimiento'],
      ['RECONNECT', 'Retomar conversación'],
      ['REPLY', 'Respuesta'],
      ['MEETING', 'Cerrar reunión'],
    ]);
    const status = fieldOf(outboundEmailObject, 'status');
    expect(status.options?.map((o) => [o.value, o.label])).toEqual([
      ['DRAFT', 'Borrador'],
      ['READY', 'Aprobado'],
      ['SENDING', 'Enviando'],
      ['SENT', 'Enviado'],
      ['DISCARDED', 'Descartado'],
    ]);
    expect(status.defaultValue).toBe("'DRAFT'");
  });

  it('email fields have the same types as the first-email fields of Hypothesis; inReplyTo is TEXT and sentAt DATE_TIME', () => {
    for (const name of ['emailTo', 'emailSubject', 'emailBody']) {
      const mine = fieldOf(outboundEmailObject, name);
      const theirs = fieldOf(hypothesisObject, name);
      expect(mine.type).toBe(theirs.type);
      expect(mine.universalSettings).toEqual(theirs.universalSettings);
    }
    expect(fieldOf(outboundEmailObject, 'inReplyTo').type).toBe('TEXT');
    expect(fieldOf(outboundEmailObject, 'sentAt').type).toBe('DATE_TIME');
    expect(fieldOf(outboundEmailObject, 'tenantId').type).toBe('TEXT');
  });

  it('has four many-to-one relations, each with its inverse side declared', () => {
    const expected = [
      { name: 'company', join: 'companyId', target: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier, inverse: COMPANY_REVERSE_FIELD_IDS.outboundEmails, def: outboundEmailsOnCompany },
      { name: 'person', join: 'personId', target: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier, inverse: PERSON_REVERSE_FIELD_IDS.outboundEmails, def: outboundEmailsOnPerson },
      { name: 'opportunity', join: 'opportunityId', target: STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.opportunity.universalIdentifier, inverse: OPPORTUNITY_REVERSE_FIELD_IDS.outboundEmails, def: outboundEmailsOnOpportunity },
    ];
    for (const e of expected) {
      const f = fieldOf(outboundEmailObject, e.name);
      expect(f.type).toBe('RELATION');
      expect(f.universalSettings).toMatchObject({ relationType: 'MANY_TO_ONE', onDelete: 'SET_NULL', joinColumnName: e.join });
      expect(f.relationTargetObjectMetadataUniversalIdentifier).toBe(e.target);
      expect(f.relationTargetFieldMetadataUniversalIdentifier).toBe(e.inverse);
      expect(e.def.errors).toEqual([]);
      const inv = e.def.config as unknown as Field & { objectUniversalIdentifier: string };
      expect(inv).toMatchObject({ universalIdentifier: e.inverse, objectUniversalIdentifier: e.target, name: 'outboundEmails', type: 'RELATION' });
      expect(inv.relationTargetObjectMetadataUniversalIdentifier).toBe(OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER);
      expect(inv.relationTargetFieldMetadataUniversalIdentifier).toBe(f.universalIdentifier);
      expect(inv.universalSettings).toMatchObject({ relationType: 'ONE_TO_MANY' });
    }
    const hyp = fieldOf(outboundEmailObject, 'commercialHypothesis');
    expect(hyp.universalSettings).toMatchObject({ relationType: 'MANY_TO_ONE', onDelete: 'SET_NULL', joinColumnName: 'commercialHypothesisId' });
    expect(hyp.relationTargetObjectMetadataUniversalIdentifier).toBe(COMMERCIAL_HYPOTHESIS_OBJECT_UNIVERSAL_IDENTIFIER);
    const inverse = fieldOf(hypothesisObject, 'outboundEmails');
    expect(inverse.universalIdentifier).toBe(COMMERCIAL_HYPOTHESIS_FIELD_IDS.outboundEmails);
    expect(hyp.relationTargetFieldMetadataUniversalIdentifier).toBe(inverse.universalIdentifier);
    expect(inverse.relationTargetFieldMetadataUniversalIdentifier).toBe(hyp.universalIdentifier);
    expect(inverse.universalSettings).toMatchObject({ relationType: 'ONE_TO_MANY' });
  });
});

describe('Correos · Bandeja de salida view and menu item (tanda 26)', () => {
  it('builds a valid kanban of outbound emails grouped by status, one column per status option', () => {
    expect(outboxView.errors).toEqual([]);
    const view = outboxView.config;
    expect(view.universalIdentifier).toBe(OUTBOX_VIEW_IDS.view);
    expect(view.name).toBe('Correos · Bandeja de salida');
    expect(view.type).toBe('KANBAN');
    expect(view.objectUniversalIdentifier).toBe(OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER);
    expect(view.mainGroupByFieldMetadataUniversalIdentifier).toBe(OUTBOUND_EMAIL_FIELD_IDS.status);
    expect(fieldOf(outboundEmailObject, 'status').options?.map((o) => o.value)).toEqual([...OUTBOX_STATUSES]);
    expect(view.groups?.map((g) => g.fieldValue)).toEqual([...OUTBOX_STATUSES]);
  });

  it('shows name, kind, emailTo, company, opportunity and sentAt (fields of the object)', () => {
    const F = OUTBOUND_EMAIL_FIELD_IDS;
    const shown = (outboxView.config.fields ?? []).map((f) => f.fieldMetadataUniversalIdentifier);
    expect(shown.slice(0, 6)).toEqual([F.name, F.kind, F.emailTo, F.company, F.opportunity, F.sentAt]);
    const ids = new Set<string>(Object.values(F));
    for (const id of shown) expect(ids.has(id)).toBe(true);
  });

  it('adds «Bandeja de salida» to the Commercial OS folder', () => {
    expect(outboxMenuItem.errors).toEqual([]);
    expect(outboxMenuItem.config).toMatchObject({
      universalIdentifier: NAVIGATION_MENU_ITEM_IDS.outbox,
      type: 'OBJECT',
      targetObjectUniversalIdentifier: OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
      folderUniversalIdentifier: NAVIGATION_MENU_ITEM_IDS.commercialOsFolder,
    });
  });
});
