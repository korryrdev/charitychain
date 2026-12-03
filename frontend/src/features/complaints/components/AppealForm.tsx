import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';

export interface AppealApplicationOption {
  id: string;
  reference: string;
  type: string;
}

export type AppealFormValues = {
  category: string;
  applicationId?: string;
  message: string;
};

export interface AppealFormProps {
  applications?: AppealApplicationOption[];
  onSubmit: (values: AppealFormValues) => void | Promise<void>;
  pending?: boolean;
}

const MIN_MESSAGE_LENGTH = 20;
const MAX_MESSAGE_LENGTH = 2000;

export function AppealForm({ applications = [], onSubmit, pending = false }: AppealFormProps) {
  const [values, setValues] = useState({
    category: 'VETTING_DECISION',
    applicationId: '',
    message: '',
  });
  const [error, setError] = useState<string | null>(null);

  const trimmedLength = values.message.trim().length;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (trimmedLength < MIN_MESSAGE_LENGTH) {
      setError(`Explain the issue in at least ${MIN_MESSAGE_LENGTH} characters.`);
      return;
    }
    setError(null);
    try {
      await onSubmit({
        category: values.category,
        applicationId: values.applicationId || undefined,
        message: values.message.trim(),
      });
      setValues({ category: 'VETTING_DECISION', applicationId: '', message: '' });
    } catch {
      // Preserve typed values so the student can retry without losing their explanation.
    }
  };

  return (
    <form className="appeal-form" noValidate onSubmit={submit}>
      <div className="cc-appeal-form__row">
        <label htmlFor="appeal-category">
          <span>Issue category</span>
          <select
            id="appeal-category"
            value={values.category}
            onChange={(event) => setValues({ ...values, category: event.target.value })}
          >
            <option value="VETTING_DECISION">Vetting decision</option>
            <option value="UNIVERSITY_RECORD">University record discrepancy</option>
            <option value="APPLICATION_STATUS">Application status</option>
            <option value="GOODS_COLLECTION">Goods collection</option>
            <option value="OTHER">Other</option>
          </select>
        </label>

        <label htmlFor="appeal-application">
          <span>Related application (optional)</span>
          <select
            id="appeal-application"
            value={values.applicationId}
            onChange={(event) => setValues({ ...values, applicationId: event.target.value })}
          >
            <option value="">No specific application</option>
            {applications.map((application) => (
              <option key={application.id} value={application.id}>
                {application.reference} · {application.type}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="cc-appeal-form__field">
        <label htmlFor="appeal-message">
          <span>What should be reviewed?</span>
        </label>
        <textarea
          id="appeal-message"
          rows={5}
          maxLength={MAX_MESSAGE_LENGTH}
          aria-describedby="appeal-message-hint"
          value={values.message}
          onChange={(event) => setValues({ ...values, message: event.target.value })}
          placeholder="Describe the record, decision, date, or collection issue clearly. Do not include passwords or codes."
        />
        <small id="appeal-message-hint" className="cc-appeal-form__hint">
          {trimmedLength} / {MAX_MESSAGE_LENGTH} characters
          {trimmedLength < MIN_MESSAGE_LENGTH ? ` (${MIN_MESSAGE_LENGTH} minimum)` : ''}
        </small>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div className="cc-appeal-form__actions">
        <button className="cc-btn cc-btn--primary" disabled={pending} type="submit">
          <Send size={15} aria-hidden="true" />
          <span>{pending ? 'Submitting…' : 'Submit review request'}</span>
        </button>
      </div>
    </form>
  );
}
