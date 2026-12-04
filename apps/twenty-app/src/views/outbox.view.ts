import { defineView, ViewType } from 'twenty-sdk/define';

import { OUTBOUND_EMAIL_FIELD_IDS as F } from 'src/constants/field-universal-identifiers';
import { OUTBOX_VIEW_IDS as IDS } from 'src/constants/layout-universal-identifiers';
import { OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER } from 'src/constants/object-universal-identifiers';
import { OutboundEmailStatus } from 'src/constants/outbound-email';

// Valores del SELECT `status` de outboundEmail, en su orden (una columna del kanban por valor).
export const OUTBOX_STATUSES = [
  OutboundEmailStatus.DRAFT,
  OutboundEmailStatus.READY,
  OutboundEmailStatus.SENDING,
  OutboundEmailStatus.SENT,
  OutboundEmailStatus.DISCARDED,
] as const;

// Tanda 26 — «Correos · Bandeja de salida»: kanban de los correos preparados por el sistema
// (seguimientos, retomar conversación, respuestas, cerrar reunión) por estado. El comercial
// revisa el borrador, lo pasa a Aprobado y lanza el workflow manual desde el registro.
export default defineView({
  universalIdentifier: IDS.view,
  name: 'Correos · Bandeja de salida',
  objectUniversalIdentifier: OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
  type: ViewType.KANBAN,
  icon: 'IconInbox',
  position: 1,
  mainGroupByFieldMetadataUniversalIdentifier: F.status,
  fields: [
    { universalIdentifier: IDS.fieldName, fieldMetadataUniversalIdentifier: F.name, position: 0, isVisible: true, size: 240 },
    { universalIdentifier: IDS.fieldKind, fieldMetadataUniversalIdentifier: F.kind, position: 1, isVisible: true, size: 150 },
    { universalIdentifier: IDS.fieldEmailTo, fieldMetadataUniversalIdentifier: F.emailTo, position: 2, isVisible: true, size: 200 },
    { universalIdentifier: IDS.fieldCompany, fieldMetadataUniversalIdentifier: F.company, position: 3, isVisible: true, size: 180 },
    { universalIdentifier: IDS.fieldOpportunity, fieldMetadataUniversalIdentifier: F.opportunity, position: 4, isVisible: true, size: 180 },
    { universalIdentifier: IDS.fieldSentAt, fieldMetadataUniversalIdentifier: F.sentAt, position: 5, isVisible: true, size: 150 },
    { universalIdentifier: IDS.fieldStatus, fieldMetadataUniversalIdentifier: F.status, position: 6, isVisible: true, size: 120 },
  ],
  groups: [
    { universalIdentifier: IDS.groupDraft, fieldValue: OutboundEmailStatus.DRAFT, position: 0, isVisible: true },
    { universalIdentifier: IDS.groupReady, fieldValue: OutboundEmailStatus.READY, position: 1, isVisible: true },
    { universalIdentifier: IDS.groupSending, fieldValue: OutboundEmailStatus.SENDING, position: 2, isVisible: true },
    { universalIdentifier: IDS.groupSent, fieldValue: OutboundEmailStatus.SENT, position: 3, isVisible: true },
    { universalIdentifier: IDS.groupDiscarded, fieldValue: OutboundEmailStatus.DISCARDED, position: 4, isVisible: true },
  ],
});
