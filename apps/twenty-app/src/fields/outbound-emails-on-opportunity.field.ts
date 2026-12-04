import {
  defineField,
  FieldType,
  RelationType,
  STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS,
} from 'twenty-sdk/define';

import {
  OPPORTUNITY_REVERSE_FIELD_IDS,
  OUTBOUND_EMAIL_FIELD_IDS,
} from 'src/constants/field-universal-identifiers';
import { OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER } from 'src/constants/object-universal-identifiers';

// Tanda 26 — lado ONE_TO_MANY en el objeto estándar opportunity. Twenty exige declarar ambos lados.
export default defineField({
  universalIdentifier: OPPORTUNITY_REVERSE_FIELD_IDS.outboundEmails,
  objectUniversalIdentifier:
    STANDARD_OBJECT_UNIVERSAL_IDENTIFIERS.opportunity.universalIdentifier,
  type: FieldType.RELATION,
  name: 'outboundEmails',
  label: 'Bandeja de salida',
  icon: 'IconInbox',
  relationTargetObjectMetadataUniversalIdentifier: OUTBOUND_EMAIL_OBJECT_UNIVERSAL_IDENTIFIER,
  relationTargetFieldMetadataUniversalIdentifier: OUTBOUND_EMAIL_FIELD_IDS.opportunity,
  universalSettings: {
    relationType: RelationType.ONE_TO_MANY,
  },
});
