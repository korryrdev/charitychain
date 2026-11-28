import React, { useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/services/errorMapper';
import { ArrowLeft, CheckCircle2, Lock, Plus, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { NeedCategory } from '@/types';

const NEED_CATEGORIES: readonly { id: NeedCategory; label: string; detail: string }[] = [
  { id: 'FEES', label: 'Fees', detail: 'Tuition or exam clearance' },
  { id: 'UPKEEP', label: 'Upkeep', detail: 'Meals & accommodation' },
  { id: 'MEDICAL', label: 'Medical', detail: 'Clinic or prescriptions' },
  { id: 'EMERGENCY', label: 'Emergency', detail: 'Urgent hardship support' },
  { id: 'BOOKS', label: 'Books', detail: 'Course texts & supplies' },
];

export const NewCasePage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const casesPath = location.pathname.startsWith('/app') ? '/app/cases' : '/committee/cases';
  const queryClient = useQueryClient();
  const formHeadingId = useId();

  const { data: subgroups = [], isLoading: subgroupsLoading } = useQuery({
    queryKey: ['case-subgroups'],
    queryFn: () => api.getSubgroups(),
  });

  const [subGroup, setSubGroup] = useState('');
  const [showNewSubgroup, setShowNewSubgroup] = useState(false);
  const [newSubCode, setNewSubCode] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [subgroupError, setSubgroupError] = useState<string | null>(null);

  const [studentName, setStudentName] = useState('');
  const [studentRegNo, setStudentRegNo] = useState('');
  const [needCategory, setNeedCategory] = useState<NeedCategory>('FEES');
  const [amountMajor, setAmountMajor] = useState('3500');
  const [justification, setJustification] = useState('');
  const [hasConsent, setHasConsent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const subgroupSelectRef = useRef<HTMLSelectElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const regInputRef = useRef<HTMLInputElement>(null);
  const consentInputRef = useRef<HTMLInputElement>(null);

  const effectiveSubGroup = subGroup || subgroups[0]?.id || '';
  const selectedSubgroupObj = subgroups.find((s) => s.id === effectiveSubGroup);
  const isNewSubgroupVisible = showNewSubgroup || (!subgroupsLoading && subgroups.length === 0);

  const createSubgroupMutation = useMutation({
    mutationFn: () => api.createSubgroup({ code: newSubCode, name: newSubName }),
    onSuccess: (created) => {
      setSubgroupError(null);
      setNewSubCode('');
      setNewSubName('');
      setShowNewSubgroup(false);
      queryClient.setQueryData(
        ['case-subgroups'],
        (prev: { id: string; code: string; name: string }[] | undefined) => {
          const list = Array.isArray(prev) ? prev : [];
          return list.some((item) => item.id === created.id) ? list : [...list, created];
        }
      );
      setSubGroup(created.id);
    },
    onError: (err: unknown) => {
      setSubgroupError(getErrorMessage(err, 'Unable to create sub-group.'));
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const amountMinor = Math.round(parseFloat(amountMajor || '0') * 100);
      return api.createCase({
        subGroupId: effectiveSubGroup,
        subGroupName: selectedSubgroupObj?.name || 'Campus Sub-group',
        studentName: studentName.trim(),
        studentRegNo: studentRegNo.trim().toUpperCase(),
        needCategory,
        requestedAmountMinor: amountMinor,
        justification: justification.trim(),
        hasConsent,
      });
    },
    onSuccess: () => {
      setFormError(null);
      queryClient.invalidateQueries({ queryKey: ['cases'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      navigate(casesPath);
    },
    onError: (err: unknown) => {
      setFormError(getErrorMessage(err, 'Unable to submit aid case.'));
    },
  });

  const handleCreateSubgroup = () => {
    const code = newSubCode.trim().toUpperCase();
    const name = newSubName.trim();
    if (!/^[A-Z0-9_-]{2,24}$/.test(code)) {
      setSubgroupError('Sub-group code must be 2–24 letters, numbers, hyphens, or underscores.');
      return;
    }
    if (name.length < 2) {
      setSubgroupError('Enter a sub-group name of at least 2 characters.');
      return;
    }
    setSubgroupError(null);
    createSubgroupMutation.mutate();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!effectiveSubGroup) {
      setFormError('Select or create a sub-group origin before submitting.');
      subgroupSelectRef.current?.focus();
      return;
    }
    if (studentName.trim().length < 2) {
      setFormError('Enter the beneficiary full name.');
      nameInputRef.current?.focus();
      return;
    }
    if (!/^[A-Za-z0-9]{2,6}\/\d{4,8}\/\d{2}$/.test(studentRegNo.trim())) {
      setFormError('Enter a valid MUST registration number (format: CTxxx/xxxxxx/yy).');
      regInputRef.current?.focus();
      return;
    }
    const parsedAmount = parseFloat(amountMajor || '0');
    if (!Number.isFinite(parsedAmount) || parsedAmount < 100) {
      setFormError('Requested support amount must be at least KES 100.');
      return;
    }
    if (justification.trim().length < 10) {
      setFormError('Add at least 10 characters explaining the need and urgency.');
      return;
    }
    if (!hasConsent) {
      setFormError('Confirm student informed consent before submitting the case.');
      consentInputRef.current?.focus();
      return;
    }

    createMutation.mutate();
  };

  const parsedMajor = Number.isFinite(parseFloat(amountMajor)) ? parseFloat(amountMajor) : 0;

  return (
    <div className="access-workspace new-case-workspace">
      <div className="cc-newcase-top">
        <button
          type="button"
          className="cc-btn cc-btn--ghost cc-btn--sm"
          onClick={() => navigate(casesPath)}
        >
          <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" />
          <span>Back to cases</span>
        </button>
      </div>

      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Case intake</p>
          <h1>New aid case</h1>
          <p className="cc-policy-lead">
            Submit a student assistance request for Malkia Committee review and 2-of-3 release authorization.
          </p>
        </div>
      </header>

      {formError && (
        <div className="cc-notice cc-notice--danger" role="alert">
          <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />
          <p>{formError}</p>
        </div>
      )}

      <form noValidate aria-labelledby={formHeadingId} className="cc-policy-editor" onSubmit={handleSubmit}>
        <h2 id={formHeadingId} className="cc-sr-only">
          Submit new aid case
        </h2>

        <div className="cc-policy-editor__main">
          <fieldset className="cc-policy-card cc-policy-fieldset">
            <legend>1. Sub-group origin</legend>

            <div className="cc-policy-field">
              <div className="cc-newcase-rowhead">
                <label htmlFor="subgroup-select">Sub-group or cohort</label>
                {subgroups.length > 0 && (
                  <button
                    type="button"
                    className="cc-textlink"
                    onClick={() => {
                      setShowNewSubgroup((v) => !v);
                      setSubgroupError(null);
                    }}
                  >
                    {showNewSubgroup ? 'Cancel new sub-group' : '+ Add sub-group'}
                  </button>
                )}
              </div>

              <select
                ref={subgroupSelectRef}
                id="subgroup-select"
                name="subGroupId"
                value={effectiveSubGroup}
                onChange={(e) => setSubGroup(e.target.value)}
                disabled={subgroups.length === 0}
              >
                {subgroups.length === 0 ? (
                  <option value="">Create a sub-group below to continue</option>
                ) : (
                  subgroups.map((sg) => (
                    <option key={sg.id} value={sg.id}>
                      {sg.name} ({sg.code})
                    </option>
                  ))
                )}
              </select>
            </div>

            {isNewSubgroupVisible && (
              <div className="cc-subgroup-panel">
                <div className="cc-subgroup-panel__head">
                  <strong>{subgroups.length === 0 ? 'Create your first sub-group' : 'Add new sub-group'}</strong>
                  <span>Stored in the registry so committee cases stay grouped cleanly.</span>
                </div>

                {subgroupError && (
                  <p className="cc-field__error" role="alert">
                    <TriangleAlert size={14} aria-hidden="true" />
                    <span>{subgroupError}</span>
                  </p>
                )}

                <div className="cc-policy-grid">
                  <div className="cc-policy-field">
                    <label htmlFor="new-subgroup-code">Sub-group code</label>
                    <input
                      id="new-subgroup-code"
                      type="text"
                      value={newSubCode}
                      onChange={(e) => setNewSubCode(e.target.value.toUpperCase())}
                      placeholder="COMPUTING"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                  </div>
                  <div className="cc-policy-field">
                    <label htmlFor="new-subgroup-name">Sub-group name</label>
                    <input
                      id="new-subgroup-name"
                      type="text"
                      value={newSubName}
                      onChange={(e) => setNewSubName(e.target.value)}
                      placeholder="School of Computing & Informatics"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                    disabled={createSubgroupMutation.isPending}
                    onClick={handleCreateSubgroup}
                  >
                    <Plus size={14} strokeWidth={2} aria-hidden="true" />
                    <span>{createSubgroupMutation.isPending ? 'Creating…' : 'Create & select'}</span>
                  </button>
                </div>
              </div>
            )}
          </fieldset>

          <fieldset className="cc-policy-card cc-policy-fieldset">
            <legend>2. Beneficiary identity</legend>
            <div className="cc-policy-grid">
              <div className="cc-policy-field">
                <label htmlFor="case-student-name">Beneficiary full name</label>
                <span id="name-hint" className="cc-policy-field__hint">
                  Encrypted off-chain; visible only to authorised reviewers.
                </span>
                <input
                  ref={nameInputRef}
                  id="case-student-name"
                  name="studentName"
                  type="text"
                  required
                  minLength={2}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Alice Muthoni"
                  aria-describedby="name-hint"
                />
              </div>

              <div className="cc-policy-field">
                <label htmlFor="case-reg-no">Registration number</label>
                <span id="reg-hint" className="cc-policy-field__hint">
                  University format: CTxxx/xxxxxx/yy
                </span>
                <input
                  ref={regInputRef}
                  id="case-reg-no"
                  name="studentRegNo"
                  type="text"
                  required
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={studentRegNo}
                  onChange={(e) => setStudentRegNo(e.target.value.toUpperCase())}
                  placeholder="CT201/102345/23"
                  aria-describedby="reg-hint"
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="cc-policy-card cc-policy-fieldset">
            <legend>3. Support details</legend>

            <fieldset className="cc-case-radio-group">
              <legend className="cc-case-radio-legend">Need category</legend>
              <div className="cc-case-radio-grid">
                {NEED_CATEGORIES.map((cat) => {
                  const selected = needCategory === cat.id;
                  return (
                    <label key={cat.id} className={`cc-case-radio-card${selected ? ' is-selected' : ''}`}>
                      <input
                        type="radio"
                        name="needCategory"
                        value={cat.id}
                        checked={selected}
                        onChange={() => setNeedCategory(cat.id)}
                        className="cc-sr-only"
                      />
                      <strong>{cat.label}</strong>
                      <span>{cat.detail}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="cc-policy-field">
              <label htmlFor="case-amount">Requested amount (KES)</label>
              <span id="amount-hint" className="cc-policy-field__hint">
                Enter full Kenyan Shillings (minimum KES 100).
              </span>
              <input
                id="case-amount"
                name="requestedAmount"
                type="number"
                min={100}
                step={50}
                required
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                aria-describedby="amount-hint"
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="case-justification">Summary & justification</label>
              <span id="just-hint" className="cc-policy-field__hint">
                Explain the need and urgency (min 10 characters). Avoid raw national ID or phone numbers.
              </span>
              <textarea
                id="case-justification"
                name="justification"
                rows={4}
                required
                minLength={10}
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                placeholder="Semester fee arrears risking exam clearance…"
                aria-describedby="just-hint"
              />
            </div>

            <div className="cc-case-consent">
              <input
                ref={consentInputRef}
                id="consent-check"
                type="checkbox"
                checked={hasConsent}
                onChange={(e) => setHasConsent(e.target.checked)}
                required
              />
              <label htmlFor="consent-check">
                <strong>Student consent captured (KDPA)</strong>
                <span>
                  I confirm the beneficiary student gave informed consent to submit this request. Direct identity stays encrypted off-chain and only salted hashes are anchored.
                </span>
              </label>
            </div>
          </fieldset>
        </div>

        <aside className="cc-policy-editor__aside">
          <div className="cc-policy-card cc-case-summary">
            <h2>Case summary</h2>

            <dl className="cc-case-summary__list">
              <div>
                <dt>Sub-group</dt>
                <dd>{selectedSubgroupObj ? `${selectedSubgroupObj.name} (${selectedSubgroupObj.code})` : 'Not selected'}</dd>
              </div>
              <div>
                <dt>Category</dt>
                <dd>{needCategory}</dd>
              </div>
              <div>
                <dt>Requested amount</dt>
                <dd className="cc-case-summary__amount">KES {parsedMajor.toLocaleString()}</dd>
              </div>
              <div>
                <dt>Student consent</dt>
                <dd>{hasConsent ? 'Confirmed' : 'Pending check'}</dd>
              </div>
            </dl>

            <div className="cc-case-steps">
              <h3>Review flow</h3>
              <ul>
                <li>
                  <Lock size={14} aria-hidden="true" />
                  <span>Identity encrypted off-chain on submission</span>
                </li>
                <li>
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>Committee reviews justification and sets approved amount</span>
                </li>
                <li>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>Release requires 2-of-3 EIP-712 signatures</span>
                </li>
              </ul>
            </div>

            <div className="cc-case-summary__actions">
              <button type="submit" className="cc-btn cc-btn--primary cc-btn--block" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Submitting case…' : 'Submit case to committee'}
              </button>
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--block"
                onClick={() => navigate(casesPath)}
              >
                Cancel
              </button>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
};
