import {
  defineObject,
  FieldType,
  OnDeleteAction,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import {
  COMMERCIAL_HYPOTHESIS_FIELD_IDS,
  COMPANY_REVERSE_FIELD_IDS,
  OPPORTUNITY_REVERSE_FIELD_IDS,
  OUTBOUND_EMAIL_FIELD_IDS as F,
  PERSON_REVERSE_FIELD_IDS,
} from 'src/constants/field-universal-identifiers';
import {
  COMMERCIAL_HYPOTHESIS_OBJECT_UNIVERSAL_IDENTIFIER,
  OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
} from 'src/constants/object-universal-identifiers';
import { OutboundEmailKind, OutboundEmailStatus } from 'src/constants/outbound-email';

// Tanda 26 — bandeja de salida. Nivel 1 de autonomía: el runtime prepara el correo (DRAFT), el
// comercial lo revisa, lo marca Aprobado (READY) y lanza el workflow manual «Commercial OS ·
// Enviar correo de la bandeja», que lo pasa a SENDING, lo envía desde su buzón y lo marca SENT
// con sentAt. Nada sale sin ese clic.
export default defineObject({
  universalIdentifier: OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
  nameSingular: 'outboundEmail',
  namePlural: 'outboundEmails',
  labelSingular: 'Correo saliente',
  labelPlural: 'Bandeja de salida',
  description:
    'Correo preparado por el sistema (seguimiento, retomar conversación, respuesta o cerrar reunión) que una persona revisa, aprueba y envía con el workflow manual.',
  icon: 'IconInbox',
  labelIdentifierFieldMetadataUniversalIdentifier: F.name,
  fields: [
    {
      universalIdentifier: F.name,
      type: FieldType.TEXT,
      name: 'name',
      label: 'Título',
      description: 'P. ej. «Seguimiento 1 — Adpan Europa S.L.».',
      icon: 'IconAbc',
      isSearchable: true,
    },
    {
      universalIdentifier: F.kind,
      type: FieldType.SELECT,
      name: 'kind',
      label: 'Tipo',
      icon: 'IconCategory',
      options: [
        { value: OutboundEmailKind.FOLLOW_UP, label: 'Seguimiento', position: 0, color: 'blue' },
        { value: OutboundEmailKind.RECONNECT, label: 'Retomar conversación', position: 1, color: 'purple' },
        { value: OutboundEmailKind.REPLY, label: 'Respuesta', position: 2, color: 'turquoise' },
        { value: OutboundEmailKind.MEETING, label: 'Cerrar reunión', position: 3, color: 'orange' },
      ],
    },
    {
      universalIdentifier: F.status,
      type: FieldType.SELECT,
      name: 'status',
      label: 'Estado',
      description:
        'Borrador: lo preparó el sistema. Aprobado: lo has revisado y se puede enviar con el workflow. Enviando / Enviado: los pone el workflow. Descartado: no se envía.',
      icon: 'IconMailCheck',
      defaultValue: `'${OutboundEmailStatus.DRAFT}'`,
      options: [
        { value: OutboundEmailStatus.DRAFT, label: 'Borrador', position: 0, color: 'gray' },
        { value: OutboundEmailStatus.READY, label: 'Aprobado', position: 1, color: 'blue' },
        { value: OutboundEmailStatus.SENDING, label: 'Enviando', position: 2, color: 'orange' },
        { value: OutboundEmailStatus.SENT, label: 'Enviado', position: 3, color: 'green' },
        { value: OutboundEmailStatus.DISCARDED, label: 'Descartado', position: 4, color: 'red' },
      ],
    },
    // Mismos tipos que los campos Email de commercialHypothesis (primer correo).
    {
      universalIdentifier: F.emailTo,
      type: FieldType.TEXT,
      name: 'emailTo',
      label: 'Para',
      description: 'Destinatario(s), separados por comas.',
      icon: 'IconMailForward',
    },
    {
      universalIdentifier: F.emailSubject,
      type: FieldType.TEXT,
      name: 'emailSubject',
      label: 'Asunto',
      icon: 'IconMail',
    },
    {
      universalIdentifier: F.emailBody,
      type: FieldType.TEXT,
      name: 'emailBody',
      label: 'Cuerpo',
      description:
        'Borrador en texto plano (firma y línea de baja incluidas). Revísalo y edítalo antes de aprobarlo; conserva la línea de baja.',
      icon: 'IconFileText',
      universalSettings: { displayedMaxRows: 12 },
    },
    {
      universalIdentifier: F.inReplyTo,
      type: FieldType.TEXT,
      name: 'inReplyTo',
      label: 'En respuesta a (Message-ID)',
      description:
        'Message-ID RFC 2822 del correo al que responde, con los <>. Vacío: se envía como correo nuevo.',
      icon: 'IconArrowBackUp',
    },
    {
      universalIdentifier: F.sentAt,
      type: FieldType.DATE_TIME,
      name: 'sentAt',
      label: 'Enviado el',
      description: 'Lo pone el workflow de envío.',
      icon: 'IconCalendarCheck',
    },
    {
      universalIdentifier: F.tenantId,
      type: FieldType.TEXT,
      name: 'tenantId',
      label: 'Tenant ID',
      description: 'LLD [C6] tenant_id, mirrors the Agent OS tenant.',
      icon: 'IconBuildingCommunity',
    },
    {
      universalIdentifier: F.company,
      type: FieldType.RELATION,
      name: 'company',
      label: 'Empresa',
      icon: 'IconBuildingSkyscraper',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.company.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: COMPANY_REVERSE_FIELD_IDS.outboundEmails,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'companyId',
      },
    },
    {
      universalIdentifier: F.person,
      type: FieldType.RELATION,
      name: 'person',
      label: 'Persona',
      icon: 'IconUser',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.person.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: PERSON_REVERSE_FIELD_IDS.outboundEmails,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'personId',
      },
    },
    {
      universalIdentifier: F.opportunity,
      type: FieldType.RELATION,
      name: 'opportunity',
      label: 'Oportunidad',
      icon: 'IconTargetArrow',
      relationTargetObjectMetadataUniversalIdentifier:
        STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.opportunity.universalIdentifier,
      relationTargetFieldMetadataUniversalIdentifier: OPPORTUNITY_REVERSE_FIELD_IDS.outboundEmails,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'opportunityId',
      },
    },
    {
      universalIdentifier: F.commercialHypothesis,
      type: FieldType.RELATION,
      name: 'commercialHypothesis',
      label: 'Hipótesis',
      icon: 'IconBulb',
      relationTargetObjectMetadataUniversalIdentifier:
        COMMERCIAL_HYPOTHESIS_OBJECT_UNIVERSAL_IDENTIFIER,
      relationTargetFieldMetadataUniversalIdentifier: COMMERCIAL_HYPOTHESIS_FIELD_IDS.outboundEmails,
      universalSettings: {
        relationType: RelationType.MANY_TO_ONE,
        onDelete: OnDeleteAction.SET_NULL,
        joinColumnName: 'commercialHypothesisId',
      },
    },
  ],
});
