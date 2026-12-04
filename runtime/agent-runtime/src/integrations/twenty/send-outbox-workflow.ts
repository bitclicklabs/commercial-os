/**
 * Definition of the Twenty workflow "Commercial OS · Enviar correo de la bandeja" (Twenty 2.45,
 * tanda 26). Same HITL design as the first-email workflow (`send-draft-workflow.ts`), for the
 * records of the `outboundEmail` object (Twenty App): follow-ups, "retomar conversación",
 * replies and "cerrar reunión". The runtime only writes the record (status DRAFT); a person
 * reviews it, sets status READY (Aprobado) and runs this workflow on that one record.
 *
 * Steps (verified against the 2.45.6 server code inside `pxos-twenty`):
 * 1. FIND_RECORDS: re-reads the outboundEmail from the database (the manual trigger carries
 *    the browser's copy, which can be stale). Every later step reads `first.*`.
 * 2. FILTER: stops the run unless status = READY and To / Subject / Body are not empty.
 * 3. UPDATE_RECORD status = SENDING before sending (a second click fails the filter; a failed
 *    send leaves SENDING visible, never a false SENT).
 * 4. SEND_EMAIL with the fresh values, the same `<pre>` body document as the first email, and
 *    `inReplyTo` = the record's `inReplyTo`. The send-email step input schema of 2.45.6
 *    (`twenty-shared/workflow`, SEND_EMAIL settings) has `input.inReplyTo: z.string().trim().optional()`
 *    and the action passes the resolved input straight to `SendEmailTool`, so the field sits
 *    next to `recipients` / `subject` / `body`. With a Message-ID (`<id@host>`) the IMAP/SMTP
 *    driver sets `In-Reply-To` and `References` (`toMailComposerOptions`) and Twenty files the
 *    sent message in the parent's thread (`getParentThreadContext`). An empty value is a new
 *    email: a null field resolves to null (`isDefined` false, no thread lookup); an empty
 *    string looks up a parent with `headerMessageId = ''` (none: imported messages always have
 *    `<…>`) and adds no header (`sendMessageInput.inReplyTo ? … : {}`). One path, no branches.
 *    retryOnFailure = 0: a retried send could duplicate an email.
 * 5. UPDATE_RECORD status = SENT and sentAt. Twenty workflows have no "now" variable; the
 *    UPDATE_RECORD of step 3 returns the updated record, so sentAt = its `updatedAt` (the
 *    moment the send started, seconds before delivery). One update, so the webhook sees a
 *    single `outboundEmail.updated` with status SENT and sentAt already set.
 *
 * Sender: the workspace member who clicked (`{{trigger.metadata.workspaceMemberId}}`), resolved
 * by Twenty to that member's first send-capable connected account, as in the first email.
 */
import { NO_RETRY_OPTIONS, TRIGGER_RECORD_ID, TRIGGER_WORKSPACE_MEMBER_ID, sendDraftEmailBodyDocument, type WorkflowDefinition } from './send-draft-workflow.js';

export const SEND_OUTBOX_WORKFLOW_NAME = 'Commercial OS · Enviar correo de la bandeja';
export const OUTBOUND_EMAIL_OBJECT = 'outboundEmail';

/** Values of the `status` SELECT of outboundEmail (Twenty App, `src/constants/outbound-email.ts`). */
export const OUTBOUND_EMAIL_STATUSES = ['DRAFT', 'READY', 'SENDING', 'SENT', 'DISCARDED'] as const;
export type OutboundEmailStatus = (typeof OUTBOUND_EMAIL_STATUSES)[number];

/** Values of the `kind` SELECT of outboundEmail. */
export const OUTBOUND_EMAIL_KINDS = ['FOLLOW_UP', 'RECONNECT', 'REPLY', 'MEETING'] as const;
export type OutboundEmailKind = (typeof OUTBOUND_EMAIL_KINDS)[number];

/** Stable ids so a re-created workflow keeps the same variable paths. */
export const SEND_OUTBOX_STEP_IDS = {
  find: '5636f524-e852-4ea6-9673-ba30c04e8521',
  filter: '065f1196-37a7-4b74-8738-357c13317664',
  markSending: '70643b38-667a-429b-9d49-916afe5ab03c',
  send: 'd9713f54-01aa-43d4-9996-416c5864b7e4',
  markSent: '0f880a64-6b67-4842-9530-67c62b507d51',
} as const;

const FILTER_GROUP_ID = '7575f014-a96a-40a9-b4a6-09260f1cb456';
const FILTER_IDS = {
  status: 'edce1c47-2e0c-4247-a1e3-08cd5c416a23',
  emailTo: '0d8dcf63-dc11-46f1-a96b-1260426452f7',
  emailSubject: '8bea5853-6067-4a86-b28d-ddcbab720b9e',
  emailBody: '6bf8a1f3-b0fe-476f-b1fa-eda1ea3fe813',
} as const;
const RECORD_FILTER_GROUP_ID = '708743e1-fa05-4ab6-866e-7ed7d5ad1543';
const RECORD_FILTER_ID = 'abaab4ca-074f-46da-b792-7afb6ac9f701';

const fresh = (field: string) => `{{${SEND_OUTBOX_STEP_IDS.find}.first.${field}}}`;

/** `updatedAt` of the record returned by the "mark SENDING" update: the send start time. */
export const SENT_AT_VARIABLE = `{{${SEND_OUTBOX_STEP_IDS.markSending}.updatedAt}}`;

export interface SendOutboxWorkflowOptions {
  /** Who sends. Default: the workspace member who clicked (see `send-draft-workflow.ts`). */
  senderId?: string;
  /** fieldMetadataId of `outboundEmail.id` (FIND_RECORDS filters reference field metadata). */
  outboundEmailIdFieldMetadataId: string;
}

export function buildSendOutboxWorkflow(opts: SendOutboxWorkflowOptions): WorkflowDefinition {
  const ids = SEND_OUTBOX_STEP_IDS;
  const textNotEmpty = (id: string, field: string, position: number) => ({
    id,
    type: 'TEXT',
    stepOutputKey: fresh(field),
    operand: 'IS_NOT_EMPTY',
    value: '',
    stepFilterGroupId: FILTER_GROUP_ID,
    positionInStepFilterGroup: position,
  });
  const update = (id: string, name: string, objectRecord: Record<string, unknown>, next: string[]) => ({
    id,
    name,
    type: 'UPDATE_RECORD',
    valid: true,
    nextStepIds: next,
    settings: {
      input: {
        objectName: OUTBOUND_EMAIL_OBJECT,
        objectRecordId: fresh('id'),
        objectRecord,
        fieldsToUpdate: Object.keys(objectRecord),
      },
      outputSchema: {},
      errorHandlingOptions: NO_RETRY_OPTIONS,
    },
  });

  return {
    name: SEND_OUTBOX_WORKFLOW_NAME,
    description:
      'Envía, desde el buzón conectado del comercial, un correo de la Bandeja de salida (seguimiento, retomar conversación, respuesta o cerrar reunión). Solo arranca a mano sobre un correo y solo envía si Estado = Aprobado (READY). Si «En respuesta a» tiene un Message-ID, sale como respuesta en el mismo hilo. Lo crea pnpm twenty:send-outbox-workflow en borrador; lo activa una persona.',
    activate: false,
    trigger: {
      name: 'Enviar correo de la bandeja',
      type: 'MANUAL',
      settings: {
        objectType: OUTBOUND_EMAIL_OBJECT,
        icon: 'IconSend',
        isPinned: true,
        availability: { type: 'SINGLE_RECORD', objectNameSingular: OUTBOUND_EMAIL_OBJECT },
        outputSchema: {},
      },
      nextStepIds: [ids.find],
    },
    steps: [
      {
        id: ids.find,
        name: 'Releer el correo',
        type: 'FIND_RECORDS',
        valid: true,
        nextStepIds: [ids.filter],
        settings: {
          input: {
            objectName: OUTBOUND_EMAIL_OBJECT,
            limit: 1,
            filter: {
              recordFilterGroups: [{ id: RECORD_FILTER_GROUP_ID, logicalOperator: 'AND' }],
              recordFilters: [
                {
                  id: RECORD_FILTER_ID,
                  type: 'UUID',
                  label: 'Id',
                  value: TRIGGER_RECORD_ID,
                  displayValue: TRIGGER_RECORD_ID,
                  operand: 'IS',
                  fieldMetadataId: opts.outboundEmailIdFieldMetadataId,
                  recordFilterGroupId: RECORD_FILTER_GROUP_ID,
                },
              ],
            },
          },
          outputSchema: {},
          errorHandlingOptions: NO_RETRY_OPTIONS,
        },
      },
      {
        id: ids.filter,
        name: 'Solo si está Aprobado y completo',
        type: 'FILTER',
        valid: true,
        nextStepIds: [ids.markSending],
        settings: {
          input: {
            stepFilterGroups: [{ id: FILTER_GROUP_ID, logicalOperator: 'AND' }],
            stepFilters: [
              {
                id: FILTER_IDS.status,
                type: 'SELECT',
                stepOutputKey: fresh('status'),
                operand: 'IS',
                value: JSON.stringify(['READY']),
                stepFilterGroupId: FILTER_GROUP_ID,
                positionInStepFilterGroup: 0,
              },
              textNotEmpty(FILTER_IDS.emailTo, 'emailTo', 1),
              textNotEmpty(FILTER_IDS.emailSubject, 'emailSubject', 2),
              textNotEmpty(FILTER_IDS.emailBody, 'emailBody', 3),
            ],
          },
          outputSchema: {},
          errorHandlingOptions: NO_RETRY_OPTIONS,
        },
      },
      update(ids.markSending, 'Marcar Enviando', { status: 'SENDING' satisfies OutboundEmailStatus }, [ids.send]),
      {
        id: ids.send,
        name: 'Enviar correo',
        type: 'SEND_EMAIL',
        valid: true,
        nextStepIds: [ids.markSent],
        settings: {
          input: {
            connectedAccountId: opts.senderId ?? TRIGGER_WORKSPACE_MEMBER_ID,
            recipients: { to: fresh('emailTo'), cc: '', bcc: '' },
            subject: fresh('emailSubject'),
            body: sendDraftEmailBodyDocument(fresh('emailBody')),
            inReplyTo: fresh('inReplyTo'),
            files: [],
          },
          outputSchema: {},
          errorHandlingOptions: NO_RETRY_OPTIONS,
        },
      },
      update(ids.markSent, 'Marcar Enviado', { status: 'SENT' satisfies OutboundEmailStatus, sentAt: SENT_AT_VARIABLE }, []),
    ],
  };
}
