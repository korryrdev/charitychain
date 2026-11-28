import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
} from 'react';
import {
  CheckCircle2,
  Copy,
  History,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';
import { authStore } from '../../store/auth.store';

type PolicyTab = 'active' | 'draft' | 'history';

type WeightKey =
  | 'unmetBalance'
  | 'microPayment'
  | 'examPeriodPayment'
  | 'financeBlock'
  | 'aidReliance';

interface PolicyWeights {
  microPayment: number;
  examPeriodPayment: number;
  financeBlock: number;
  aidReliance: number;
  unmetBalance: number;
}

interface PolicyPenalties {
  previousAssistancePerRecord: number;
  maximumPreviousAssistance: number;
}

interface PolicyThresholds {
  verifiedScore: number;
  manualReviewScore: number;
  microPaymentMaximum: number;
  minimumMicroPayments: number;
  examPaymentWindowDays: number;
  examPaymentOccurrencesForFullScore: number;
  financeBlocksForFullScore: number;
  balanceRatioForFullScore: number;
  previousAssistanceLookbackRecords: number;
}

interface NormalizedPolicyConfig {
  weights: PolicyWeights;
  penalties: PolicyPenalties;
  thresholds: PolicyThresholds;
}

interface VettingPolicyRecord {
  id?: string;
  version: string;
  name: string;
  active?: boolean;
  createdAt?: string;
  configuration: NormalizedPolicyConfig;
  _count?: {
    vettingRuns?: number;
  };
}

interface DraftState {
  version: string;
  name: string;
  configuration: NormalizedPolicyConfig;
}

const DEFAULT_CONFIG: NormalizedPolicyConfig = {
  weights: {
    unmetBalance: 30,
    microPayment: 25,
    examPeriodPayment: 15,
    financeBlock: 15,
    aidReliance: 15,
  },
  penalties: {
    previousAssistancePerRecord: 5,
    maximumPreviousAssistance: 10,
  },
  thresholds: {
    verifiedScore: 70,
    manualReviewScore: 45,
    microPaymentMaximum: 5000,
    minimumMicroPayments: 3,
    examPaymentWindowDays: 3,
    examPaymentOccurrencesForFullScore: 2,
    financeBlocksForFullScore: 2,
    balanceRatioForFullScore: 0.5,
    previousAssistanceLookbackRecords: 2,
  },
};

const FACTOR_META: readonly {
  key: WeightKey;
  label: string;
  shortLabel: string;
  ruleSummary: (cfg: NormalizedPolicyConfig) => string;
}[] = [
  {
    key: 'unmetBalance',
    label: 'Unmet fee balance',
    shortLabel: 'Unmet balance',
    ruleSummary: (cfg) =>
      `Full ${cfg.weights.unmetBalance} pts once unpaid balance reaches ${Math.round(cfg.thresholds.balanceRatioForFullScore * 100)}% of semester charges.`,
  },
  {
    key: 'microPayment',
    label: 'Micro-payment pattern',
    shortLabel: 'Micro-payments',
    ruleSummary: (cfg) =>
      `Household payments up to KES ${cfg.thresholds.microPaymentMaximum.toLocaleString()}; ${cfg.thresholds.minimumMicroPayments}+ qualify for full ratio score.`,
  },
  {
    key: 'examPeriodPayment',
    label: 'Exam-period payments',
    shortLabel: 'Exam window',
    ruleSummary: (cfg) =>
      `Household payments within ${cfg.thresholds.examPaymentWindowDays} days before exams (${cfg.thresholds.examPaymentOccurrencesForFullScore} for full points).`,
  },
  {
    key: 'financeBlock',
    label: 'Finance restrictions',
    shortLabel: 'Fee blocks',
    ruleSummary: (cfg) =>
      `Exam clearance, portal, or results holds (${cfg.thresholds.financeBlocksForFullScore} qualifying holds for full points).`,
  },
  {
    key: 'aidReliance',
    label: 'External aid reliance',
    shortLabel: 'Aid reliance',
    ruleSummary: () =>
      `Full score when disbursed external aid still leaves an unpaid fee gap (half points if settled).`,
  },
];

const VERSION_REGEX = /^[A-Za-z0-9][A-Za-z0-9._-]{2,40}$/;

function toNumber(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeConfig(raw: Record<string, unknown> | undefined): NormalizedPolicyConfig {
  const weights = (raw?.weights ?? {}) as Record<string, unknown>;
  const penalties = (raw?.penalties ?? {}) as Record<string, unknown>;
  const thresholds = (raw?.thresholds ?? {}) as Record<string, unknown>;

  return {
    weights: {
      unmetBalance: toNumber(weights.unmetBalance, DEFAULT_CONFIG.weights.unmetBalance),
      microPayment: toNumber(weights.microPayment, DEFAULT_CONFIG.weights.microPayment),
      examPeriodPayment: toNumber(weights.examPeriodPayment, DEFAULT_CONFIG.weights.examPeriodPayment),
      financeBlock: toNumber(weights.financeBlock, DEFAULT_CONFIG.weights.financeBlock),
      aidReliance: toNumber(weights.aidReliance, DEFAULT_CONFIG.weights.aidReliance),
    },
    penalties: {
      previousAssistancePerRecord: toNumber(
        penalties.previousAssistancePerRecord,
        DEFAULT_CONFIG.penalties.previousAssistancePerRecord
      ),
      maximumPreviousAssistance: toNumber(
        penalties.maximumPreviousAssistance,
        DEFAULT_CONFIG.penalties.maximumPreviousAssistance
      ),
    },
    thresholds: {
      verifiedScore: toNumber(thresholds.verifiedScore, DEFAULT_CONFIG.thresholds.verifiedScore),
      manualReviewScore: toNumber(thresholds.manualReviewScore, DEFAULT_CONFIG.thresholds.manualReviewScore),
      microPaymentMaximum: toNumber(thresholds.microPaymentMaximum, DEFAULT_CONFIG.thresholds.microPaymentMaximum),
      minimumMicroPayments: toNumber(thresholds.minimumMicroPayments, DEFAULT_CONFIG.thresholds.minimumMicroPayments),
      examPaymentWindowDays: toNumber(thresholds.examPaymentWindowDays, DEFAULT_CONFIG.thresholds.examPaymentWindowDays),
      examPaymentOccurrencesForFullScore: toNumber(
        thresholds.examPaymentOccurrencesForFullScore,
        DEFAULT_CONFIG.thresholds.examPaymentOccurrencesForFullScore
      ),
      financeBlocksForFullScore: toNumber(
        thresholds.financeBlocksForFullScore,
        DEFAULT_CONFIG.thresholds.financeBlocksForFullScore
      ),
      balanceRatioForFullScore: toNumber(
        thresholds.balanceRatioForFullScore,
        DEFAULT_CONFIG.thresholds.balanceRatioForFullScore
      ),
      previousAssistanceLookbackRecords: toNumber(
        thresholds.previousAssistanceLookbackRecords,
        DEFAULT_CONFIG.thresholds.previousAssistanceLookbackRecords
      ),
    },
  };
}

function normalizePolicy(raw: Record<string, any>): VettingPolicyRecord {
  return {
    id: raw.id ? String(raw.id) : undefined,
    version: String(raw.version ?? 'need-index-v1'),
    name: String(raw.name ?? 'Need Index Policy'),
    active: Boolean(raw.active ?? true),
    createdAt: raw.createdAt ? String(raw.createdAt) : undefined,
    configuration: normalizeConfig((raw.configuration ?? {}) as Record<string, unknown>),
    _count: raw._count,
  };
}

function suggestNextVersion(baseVersion: string, existingVersions: string[]): string {
  const existingSet = new Set(existingVersions.map((v) => v.toLowerCase()));
  const match = /^(.*?)(\d+)$/.exec(baseVersion.trim());
  let candidate = match
    ? `${match[1]}${Number(match[2]) + 1}`
    : `${baseVersion.replace(/\.$/, '')}-v2`;
  let counter = match ? Number(match[2]) + 1 : 2;

  while (existingSet.has(candidate.toLowerCase()) && counter < 999) {
    counter += 1;
    candidate = match ? `${match[1]}${counter}` : `${baseVersion}-v${counter}`;
  }
  return candidate;
}

function suggestNextName(baseName: string, nextVersion: string): string {
  const versionSuffix = /(v\d+)$/i.exec(nextVersion);
  const cleaned = baseName.replace(/\s+v\d+$/i, '').trim();
  return versionSuffix ? `${cleaned} ${versionSuffix[1]}` : `${cleaned} (Updated)`;
}

function createDraftFromPolicy(source: VettingPolicyRecord, existingVersions: string[]): DraftState {
  const nextVersion = suggestNextVersion(source.version, existingVersions);
  return {
    version: nextVersion,
    name: suggestNextName(source.name, nextVersion),
    configuration: {
      weights: { ...source.configuration.weights },
      penalties: { ...source.configuration.penalties },
      thresholds: { ...source.configuration.thresholds },
    },
  };
}

function formatDate(iso?: string): string {
  if (!iso) return 'Active configuration';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Active configuration';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

interface ScoreBandBarProps {
  manualScore: number;
  verifiedScore: number;
}

function ScoreBandBar({ manualScore, verifiedScore }: ScoreBandBarProps) {
  const safeManual = Math.max(0, Math.min(100, manualScore));
  const safeVerified = Math.max(safeManual, Math.min(100, verifiedScore));
  const manualWidth = Math.max(0, safeVerified - safeManual);
  const verifiedWidth = Math.max(0, 100 - safeVerified);

  return (
    <div className="cc-policy-band">
      <div className="cc-policy-band__track" role="img" aria-label={`Score bands: Ineligible below ${safeManual}, Manual review ${safeManual} to ${safeVerified - 1}, Verified ${safeVerified} and above`}>
        <div className="cc-policy-band__seg cc-policy-band__seg--ineligible" style={{ width: `${safeManual}%` }} />
        <div className="cc-policy-band__seg cc-policy-band__seg--manual" style={{ width: `${manualWidth}%` }} />
        <div className="cc-policy-band__seg cc-policy-band__seg--verified" style={{ width: `${verifiedWidth}%` }} />
      </div>
      <div className="cc-policy-band__legend">
        <span>
          <i className="cc-band-dot cc-band-dot--ineligible" aria-hidden="true" />
          Ineligible: 0–{Math.max(0, safeManual - 1)}
        </span>
        <span>
          <i className="cc-band-dot cc-band-dot--manual" aria-hidden="true" />
          Manual review: {safeManual}–{Math.max(safeManual, safeVerified - 1)}
        </span>
        <span>
          <i className="cc-band-dot cc-band-dot--verified" aria-hidden="true" />
          Auto-verified: {safeVerified}–100
        </span>
      </div>
    </div>
  );
}

export function PolicyConfigurationPage() {
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get);
  const canManage = useMemo(() => {
    if (!session) return true;
    return session.permissions?.includes('vetting-policy:manage') || session.roles?.includes('ADMINISTRATOR');
  }, [session]);

  const [tab, setTab] = useState<PolicyTab>('active');
  const [loading, setLoading] = useState(true);
  const [policy, setPolicy] = useState<VettingPolicyRecord | null>(null);
  const [history, setHistory] = useState<VettingPolicyRecord[]>([]);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedAttempt, setSubmittedAttempt] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const errorBannerRef = useRef<HTMLDivElement>(null);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const formHeadingId = useId();
  const versionHintId = useId();
  const versionErrorId = useId();
  const nameErrorId = useId();
  const thresholdErrorId = useId();
  const weightsErrorId = useId();

  const fetchPoliciesData = useCallback(async () => {
    const [activeRes, listRes] = await Promise.all([
      adminApi.activeVettingPolicy(),
      adminApi.vettingPolicies().catch(() => null),
    ]);
    const normalizedActive = normalizePolicy((activeRes.policy ?? activeRes) as Record<string, any>);
    const rawHistory = Array.isArray(listRes?.policies)
      ? listRes.policies.map((item: Record<string, any>) => normalizePolicy(item))
      : [normalizedActive];
    return { normalizedActive, rawHistory };
  }, []);

  const applyLoadedPolicies = useCallback(
    (normalizedActive: VettingPolicyRecord, rawHistory: VettingPolicyRecord[]) => {
      setPolicy(normalizedActive);
      setHistory(rawHistory);
      const versions = rawHistory.map((item: VettingPolicyRecord) => item.version);
      setDraft(createDraftFromPolicy(normalizedActive, versions));
      setTouched({});
      setSubmittedAttempt(false);
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    fetchPoliciesData()
      .then(({ normalizedActive, rawHistory }) => {
        if (!cancelled) applyLoadedPolicies(normalizedActive, rawHistory);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Failed to load active vetting policy.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchPoliciesData, applyLoadedPolicies]);

  const weightTotal = useMemo(() => {
    if (!draft) return 0;
    return Object.values(draft.configuration.weights).reduce((sum, item) => sum + Number(item || 0), 0);
  }, [draft]);

  const validation = useMemo(() => {
    if (!draft) {
      return {
        version: null as string | null,
        name: null as string | null,
        weights: null as string | null,
        thresholds: null as string | null,
        valid: false,
      };
    }

    const versionValue = draft.version.trim();
    let versionError: string | null = null;
    if (!versionValue) versionError = 'Enter a version identifier (for example, need-index-v2).';
    else if (!VERSION_REGEX.test(versionValue)) {
      versionError = 'Use 3–41 letters, numbers, dots, underscores, or hyphens starting with a letter or digit.';
    } else if (history.some((item) => item.version.toLowerCase() === versionValue.toLowerCase())) {
      versionError = `Version “${versionValue}” already exists. Pick a new identifier.`;
    }

    const nameValue = draft.name.trim();
    const nameError =
      nameValue.length < 3 || nameValue.length > 100
        ? 'Policy name must be between 3 and 100 characters.'
        : null;

    const weightsError =
      weightTotal !== 100
        ? `Factor weights total ${weightTotal}; adjust them to equal exactly 100.`
        : null;

    const { verifiedScore, manualReviewScore, balanceRatioForFullScore } = draft.configuration.thresholds;
    let thresholdsError: string | null = null;
    if (manualReviewScore >= verifiedScore) {
      thresholdsError = 'Manual-review threshold must stay below the Verified score threshold.';
    } else if (balanceRatioForFullScore <= 0 || balanceRatioForFullScore > 1) {
      thresholdsError = 'Full-score unpaid balance ratio must be between 0.05 and 1.00.';
    }

    return {
      version: versionError,
      name: nameError,
      weights: weightsError,
      thresholds: thresholdsError,
      valid: !versionError && !nameError && !weightsError && !thresholdsError,
    };
  }, [draft, history, weightTotal]);

  const changesFromActive = useMemo(() => {
    if (!policy || !draft) return [];
    const diffs: string[] = [];
    const activeCfg = policy.configuration;
    const draftCfg = draft.configuration;

    for (const factor of FACTOR_META) {
      const prev = activeCfg.weights[factor.key];
      const next = draftCfg.weights[factor.key];
      if (prev !== next) diffs.push(`${factor.shortLabel} weight: ${prev} → ${next} pts`);
    }
    if (activeCfg.thresholds.verifiedScore !== draftCfg.thresholds.verifiedScore) {
      diffs.push(
        `Verified threshold: ${activeCfg.thresholds.verifiedScore} → ${draftCfg.thresholds.verifiedScore} pts`
      );
    }
    if (activeCfg.thresholds.manualReviewScore !== draftCfg.thresholds.manualReviewScore) {
      diffs.push(
        `Manual-review threshold: ${activeCfg.thresholds.manualReviewScore} → ${draftCfg.thresholds.manualReviewScore} pts`
      );
    }
    if (activeCfg.thresholds.microPaymentMaximum !== draftCfg.thresholds.microPaymentMaximum) {
      diffs.push(
        `Micro-payment cap: KES ${activeCfg.thresholds.microPaymentMaximum.toLocaleString()} → KES ${draftCfg.thresholds.microPaymentMaximum.toLocaleString()}`
      );
    }
    if (activeCfg.thresholds.minimumMicroPayments !== draftCfg.thresholds.minimumMicroPayments) {
      diffs.push(
        `Min micro-payments: ${activeCfg.thresholds.minimumMicroPayments} → ${draftCfg.thresholds.minimumMicroPayments}`
      );
    }
    if (activeCfg.thresholds.examPaymentWindowDays !== draftCfg.thresholds.examPaymentWindowDays) {
      diffs.push(
        `Exam window: ${activeCfg.thresholds.examPaymentWindowDays} → ${draftCfg.thresholds.examPaymentWindowDays} days`
      );
    }
    if (
      activeCfg.thresholds.examPaymentOccurrencesForFullScore !==
      draftCfg.thresholds.examPaymentOccurrencesForFullScore
    ) {
      diffs.push(
        `Exam payments for full score: ${activeCfg.thresholds.examPaymentOccurrencesForFullScore} → ${draftCfg.thresholds.examPaymentOccurrencesForFullScore}`
      );
    }
    if (activeCfg.thresholds.financeBlocksForFullScore !== draftCfg.thresholds.financeBlocksForFullScore) {
      diffs.push(
        `Finance holds for full score: ${activeCfg.thresholds.financeBlocksForFullScore} → ${draftCfg.thresholds.financeBlocksForFullScore}`
      );
    }
    if (activeCfg.thresholds.balanceRatioForFullScore !== draftCfg.thresholds.balanceRatioForFullScore) {
      diffs.push(
        `Unpaid balance ratio: ${Math.round(activeCfg.thresholds.balanceRatioForFullScore * 100)}% → ${Math.round(draftCfg.thresholds.balanceRatioForFullScore * 100)}%`
      );
    }
    if (
      activeCfg.thresholds.previousAssistanceLookbackRecords !==
      draftCfg.thresholds.previousAssistanceLookbackRecords
    ) {
      diffs.push(
        `Prior aid lookback: ${activeCfg.thresholds.previousAssistanceLookbackRecords} → ${draftCfg.thresholds.previousAssistanceLookbackRecords} records`
      );
    }
    if (activeCfg.penalties.previousAssistancePerRecord !== draftCfg.penalties.previousAssistancePerRecord) {
      diffs.push(
        `Penalty per prior record: -${activeCfg.penalties.previousAssistancePerRecord} → -${draftCfg.penalties.previousAssistancePerRecord} pts`
      );
    }
    if (activeCfg.penalties.maximumPreviousAssistance !== draftCfg.penalties.maximumPreviousAssistance) {
      diffs.push(
        `Max prior aid penalty: -${activeCfg.penalties.maximumPreviousAssistance} → -${draftCfg.penalties.maximumPreviousAssistance} pts`
      );
    }

    return diffs;
  }, [policy, draft]);

  const markTouched = (field: string) => setTouched((prev) => ({ ...prev, [field]: true }));

  const updateWeight = (key: WeightKey, value: number) => {
    const safe = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            configuration: {
              ...prev.configuration,
              weights: { ...prev.configuration.weights, [key]: safe },
            },
          }
        : prev
    );
  };

  const updateThreshold = (key: keyof PolicyThresholds, value: number) => {
    const safe = Number.isFinite(value) ? value : 0;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            configuration: {
              ...prev.configuration,
              thresholds: { ...prev.configuration.thresholds, [key]: safe },
            },
          }
        : prev
    );
  };

  const updatePenalty = (key: keyof PolicyPenalties, value: number) => {
    const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            configuration: {
              ...prev.configuration,
              penalties: { ...prev.configuration.penalties, [key]: safe },
            },
          }
        : prev
    );
  };

  const handlePublish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;

    setSubmittedAttempt(true);
    setError(null);

    if (!validation.valid) {
      if (validation.version) versionInputRef.current?.focus();
      else if (validation.thresholds) manualInputRef.current?.focus();
      else errorBannerRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const response = await adminApi.publishVettingPolicy({
        version: draft.version.trim(),
        name: draft.name.trim(),
        configuration: draft.configuration,
      });
      const published = normalizePolicy((response.policy ?? response) as Record<string, any>);
      setBanner(`Published and activated ${published.name} (${published.version}). All future vetting runs use this version.`);
      const { normalizedActive, rawHistory } = await fetchPoliciesData();
      applyLoadedPolicies(normalizedActive, rawHistory);
      setTab('active');
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Unable to publish vetting policy.'));
      errorBannerRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const cloneIntoDraft = (source: VettingPolicyRecord) => {
    const versions = history.map((item) => item.version);
    setDraft(createDraftFromPolicy(source, versions));
    setTouched({});
    setSubmittedAttempt(false);
    setError(null);
    setTab('draft');
  };

  const showVersionError = Boolean((touched.version || submittedAttempt) && validation.version);
  const showNameError = Boolean((touched.name || submittedAttempt) && validation.name);
  const showThresholdsError = Boolean((touched.thresholds || submittedAttempt) && validation.thresholds);
  const showWeightsError = Boolean((touched.weights || submittedAttempt) && validation.weights);

  return (
    <main className="portal-page admin-page access-workspace policy-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Policy configuration</p>
          <h1>Versioned vetting rules</h1>
          <p className="cc-policy-lead">
            Inspect active Need Index weights and publish versioned updates. Past vetting runs remain pinned to their original policy.
          </p>
        </div>

        {canManage && policy && (
          <button
            type="button"
            className="cc-btn cc-btn--primary"
            onClick={() => {
              if (tab === 'draft') setTab('active');
              else cloneIntoDraft(policy);
            }}
          >
            {tab === 'draft' ? (
              <>Back to active policy</>
            ) : (
              <>
                <Plus size={17} strokeWidth={2} aria-hidden="true" />
                New policy version
              </>
            )}
          </button>
        )}
      </header>

      {banner && (
        <div className="cc-notice cc-notice--success cc-access-banner" role="status">
          <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          <p>{banner}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss message"
            onClick={() => setBanner(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {error && (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          className="cc-notice cc-notice--danger cc-access-banner"
          role="alert"
        >
          <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />
          <p>{error}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="cc-tabs" role="tablist" aria-label="Policy configuration views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          className="cc-tab"
          onClick={() => setTab('active')}
        >
          <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Active rules</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'draft'}
          className="cc-tab"
          onClick={() => setTab('draft')}
        >
          <SlidersHorizontal size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Publish new version</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className="cc-tab"
          onClick={() => setTab('history')}
        >
          <History size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Version history</span>
          {history.length > 0 && <span className="cc-tab__count">{history.length}</span>}
        </button>
      </div>

      {loading && !policy && (
        <div className="cc-policy-skeleton" aria-busy="true">
          Loading active vetting policy…
        </div>
      )}

      {!loading && policy && tab === 'active' && (
        <div className="cc-policy-view">
          <section className="cc-policy-summary" aria-label="Active policy summary">
            <article className="cc-policy-stat cc-policy-stat--primary">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Active version</span>
                <span className="cc-policy-badge cc-policy-badge--active">Active</span>
              </div>
              <strong className="cc-policy-stat__value">{policy.version}</strong>
              <p className="cc-policy-stat__sub">
                {policy.name} · {formatDate(policy.createdAt)}
              </p>
            </article>

            <article className="cc-policy-stat">
              <span className="cc-policy-stat__label">Verified cut-off</span>
              <strong className="cc-policy-stat__value">{policy.configuration.thresholds.verifiedScore} / 100</strong>
              <p className="cc-policy-stat__sub">
                Manual review starts at {policy.configuration.thresholds.manualReviewScore} pts
              </p>
            </article>

            <article className="cc-policy-stat">
              <span className="cc-policy-stat__label">Factor budget & deduction cap</span>
              <strong className="cc-policy-stat__value">
                {Object.values(policy.configuration.weights).reduce((sum, item) => sum + item, 0)} pts
              </strong>
              <p className="cc-policy-stat__sub">
                Prior aid penalty: -{policy.configuration.penalties.previousAssistancePerRecord} pts each (max -
                {policy.configuration.penalties.maximumPreviousAssistance} pts)
              </p>
            </article>
          </section>

          <section className="cc-policy-card" aria-labelledby="active-bands-title">
            <div className="cc-policy-card__head">
              <div>
                <h2 id="active-bands-title">Outcome score bands</h2>
                <p className="cc-policy-card__sub">
                  Verified records still pass through 2-of-3 committee approval; missing fee statements or duplicate flags route automatically to Manual review.
                </p>
              </div>
            </div>
            <ScoreBandBar
              manualScore={policy.configuration.thresholds.manualReviewScore}
              verifiedScore={policy.configuration.thresholds.verifiedScore}
            />
          </section>

          <section className="cc-policy-card" aria-labelledby="active-factors-title">
            <div className="cc-policy-card__head">
              <div>
                <h2 id="active-factors-title">Need Index factors</h2>
                <p className="cc-policy-card__sub">
                  Five institutional evidence signals weighted out of 100 points, adjusted for recent assistance history.
                </p>
              </div>
              {canManage && (
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={() => cloneIntoDraft(policy)}
                >
                  Edit as new version
                </button>
              )}
            </div>

            <div className="cc-policy-factor-list">
              {FACTOR_META.map((factor) => {
                const weight = policy.configuration.weights[factor.key];
                return (
                  <div key={factor.key} className="cc-policy-factor-row">
                    <div className="cc-policy-factor-row__info">
                      <span className="cc-policy-factor-row__title">{factor.label}</span>
                      <span className="cc-policy-factor-row__rule">{factor.ruleSummary(policy.configuration)}</span>
                    </div>
                    <div className="cc-policy-factor-row__meter">
                      <div className="cc-policy-meter-track" aria-hidden="true">
                        <div className="cc-policy-meter-fill" style={{ width: `${Math.min(100, Math.max(0, weight))}%` }} />
                      </div>
                      <strong className="cc-policy-factor-row__pts">{weight} pts</strong>
                    </div>
                  </div>
                );
              })}

              <div className="cc-policy-factor-row cc-policy-factor-row--penalty">
                <div className="cc-policy-factor-row__info">
                  <span className="cc-policy-factor-row__title">Previous assistance adjustment</span>
                  <span className="cc-policy-factor-row__rule">
                    Inspects last {policy.configuration.thresholds.previousAssistanceLookbackRecords} assistance record(s); deducts{' '}
                    {policy.configuration.penalties.previousAssistancePerRecord} pts per record, capped at{' '}
                    {policy.configuration.penalties.maximumPreviousAssistance} pts.
                  </span>
                </div>
                <div className="cc-policy-factor-row__meter">
                  <strong className="cc-policy-factor-row__pts cc-policy-factor-row__pts--warn">
                    Up to -{policy.configuration.penalties.maximumPreviousAssistance} pts
                  </strong>
                </div>
              </div>
            </div>
          </section>

          <section className="cc-policy-safeguards" aria-labelledby="policy-safeguards-title">
            <h2 id="policy-safeguards-title">Protected governance rules</h2>
            <ul>
              <li>Publishing a version activates it immediately for new submissions while preserving past vetting runs unchanged.</li>
              <li>Positive factor weights must total exactly 100 and the Manual-review threshold must stay below the Verified score.</li>
              <li>Vetting scores advise decisions only; final disbursements require two distinct committee signatories.</li>
            </ul>
          </section>
        </div>
      )}

      {!loading && policy && draft && tab === 'draft' && (
        <div className="cc-policy-view">
          {!canManage ? (
            <div className="cc-notice cc-notice--info" role="status">
              <Lock size={18} strokeWidth={2} aria-hidden="true" />
              <p>
                Read-only preview: publishing a new vetting policy version requires the <code>vetting-policy:manage</code> permission.
              </p>
            </div>
          ) : (
            <form
              noValidate
              aria-labelledby={formHeadingId}
              className="cc-policy-editor"
              onSubmit={handlePublish}
            >
              <h2 id={formHeadingId} className="cc-sr-only">
                Publish new vetting policy version
              </h2>

              <div className="cc-policy-editor__main">
                <fieldset className="cc-policy-card cc-policy-fieldset">
                  <legend>1. Factor weights (must total 100)</legend>
                  <div className="cc-policy-fieldset__bar">
                    <span
                      className={`cc-policy-total ${weightTotal === 100 ? 'is-valid' : 'is-invalid'}`}
                      role="status"
                      aria-live="polite"
                    >
                      Total: {weightTotal} / 100 pts
                      {weightTotal !== 100 && (
                        <span> ({weightTotal < 100 ? `${100 - weightTotal} left` : `${weightTotal - 100} over`})</span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost cc-btn--sm"
                      onClick={() => cloneIntoDraft(policy)}
                    >
                      <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
                      Reset to active
                    </button>
                  </div>

                  {showWeightsError && validation.weights && (
                    <p id={weightsErrorId} className="cc-field__error" role="alert">
                      <TriangleAlert size={15} aria-hidden="true" />
                      <span>{validation.weights}</span>
                    </p>
                  )}

                  <div className="cc-policy-weight-inputs">
                    {FACTOR_META.map((factor) => {
                      const value = draft.configuration.weights[factor.key];
                      const rangeId = `weight-range-${factor.key}`;
                      const numId = `weight-num-${factor.key}`;
                      const hintId = `weight-hint-${factor.key}`;
                      return (
                        <div key={factor.key} className="cc-policy-weight-item">
                          <div className="cc-policy-weight-item__head">
                            <label htmlFor={numId} className="cc-policy-weight-item__label">
                              {factor.label}
                            </label>
                            <span id={hintId} className="cc-policy-weight-item__hint">
                              {factor.ruleSummary(draft.configuration)}
                            </span>
                          </div>
                          <div className="cc-policy-weight-item__controls">
                            <input
                              id={rangeId}
                              type="range"
                              min={0}
                              max={100}
                              step={1}
                              aria-label={`${factor.label} slider`}
                              value={value}
                              style={{ '--progress': `${value}%` } as CSSProperties}
                              onChange={(event) => {
                                markTouched('weights');
                                updateWeight(factor.key, Number(event.target.value));
                              }}
                            />
                            <div className="cc-policy-num-wrap">
                              <input
                                id={numId}
                                type="number"
                                min={0}
                                max={100}
                                step={1}
                                inputMode="numeric"
                                aria-describedby={showWeightsError ? `${hintId} ${weightsErrorId}` : hintId}
                                aria-invalid={showWeightsError ? 'true' : 'false'}
                                value={value}
                                onBlur={() => markTouched('weights')}
                                onChange={(event) => updateWeight(factor.key, Number(event.target.value))}
                              />
                              <span>pts</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </fieldset>

                <fieldset className="cc-policy-card cc-policy-fieldset">
                  <legend>2. Outcome thresholds & evidence rules</legend>

                  <ScoreBandBar
                    manualScore={draft.configuration.thresholds.manualReviewScore}
                    verifiedScore={draft.configuration.thresholds.verifiedScore}
                  />

                  <div className="cc-policy-grid">
                    <div className="cc-policy-field">
                      <label htmlFor="verified-score">Verified score threshold (0–100)</label>
                      <span className="cc-policy-field__hint" id="verified-hint">
                        Minimum Need Index score for automatic verification.
                      </span>
                      <input
                        id="verified-score"
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        required
                        aria-describedby="verified-hint"
                        aria-invalid={showThresholdsError ? 'true' : 'false'}
                        value={draft.configuration.thresholds.verifiedScore}
                        onBlur={() => markTouched('thresholds')}
                        onChange={(event) => updateThreshold('verifiedScore', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="manual-score">Manual-review threshold (0–99)</label>
                      <span className="cc-policy-field__hint" id="manual-hint">
                        Scores below this threshold mark applications Ineligible.
                      </span>
                      <input
                        ref={manualInputRef}
                        id="manual-score"
                        type="number"
                        min={0}
                        max={99}
                        step={1}
                        required
                        className={showThresholdsError ? 'is-field-invalid' : ''}
                        aria-describedby={showThresholdsError ? `manual-hint ${thresholdErrorId}` : 'manual-hint'}
                        aria-invalid={showThresholdsError ? 'true' : 'false'}
                        value={draft.configuration.thresholds.manualReviewScore}
                        onBlur={() => markTouched('thresholds')}
                        onChange={(event) => updateThreshold('manualReviewScore', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="balance-ratio">Full-score unpaid balance ratio (0.05–1.00)</label>
                      <span className="cc-policy-field__hint" id="ratio-hint">
                        Example: 0.5 means 50% unpaid charges earns full balance points.
                      </span>
                      <input
                        id="balance-ratio"
                        type="number"
                        min={0.05}
                        max={1}
                        step={0.05}
                        required
                        aria-describedby="ratio-hint"
                        value={draft.configuration.thresholds.balanceRatioForFullScore}
                        onBlur={() => markTouched('thresholds')}
                        onChange={(event) => updateThreshold('balanceRatioForFullScore', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="micro-max">Micro-payment cap (KES)</label>
                      <span className="cc-policy-field__hint" id="micro-max-hint">
                        Largest payment amount counted as a fragmented micro-payment.
                      </span>
                      <input
                        id="micro-max"
                        type="number"
                        min={1}
                        step={100}
                        required
                        aria-describedby="micro-max-hint"
                        value={draft.configuration.thresholds.microPaymentMaximum}
                        onChange={(event) => updateThreshold('microPaymentMaximum', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="micro-min">Minimum micro-payments</label>
                      <input
                        id="micro-min"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={draft.configuration.thresholds.minimumMicroPayments}
                        onChange={(event) => updateThreshold('minimumMicroPayments', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="exam-days">Exam window (days before exams)</label>
                      <input
                        id="exam-days"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={draft.configuration.thresholds.examPaymentWindowDays}
                        onChange={(event) => updateThreshold('examPaymentWindowDays', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="exam-count">Exam payments for full score</label>
                      <input
                        id="exam-count"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={draft.configuration.thresholds.examPaymentOccurrencesForFullScore}
                        onChange={(event) =>
                          updateThreshold('examPaymentOccurrencesForFullScore', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="blocks-count">Finance blocks for full score</label>
                      <input
                        id="blocks-count"
                        type="number"
                        min={1}
                        step={1}
                        required
                        value={draft.configuration.thresholds.financeBlocksForFullScore}
                        onChange={(event) => updateThreshold('financeBlocksForFullScore', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="lookback-count">Prior assistance lookback records</label>
                      <input
                        id="lookback-count"
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={draft.configuration.thresholds.previousAssistanceLookbackRecords}
                        onChange={(event) =>
                          updateThreshold('previousAssistanceLookbackRecords', Number(event.target.value))
                        }
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="penalty-per">Penalty per prior record (pts)</label>
                      <input
                        id="penalty-per"
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={draft.configuration.penalties.previousAssistancePerRecord}
                        onChange={(event) => updatePenalty('previousAssistancePerRecord', Number(event.target.value))}
                      />
                    </div>

                    <div className="cc-policy-field">
                      <label htmlFor="penalty-max">Maximum prior assistance penalty (pts)</label>
                      <input
                        id="penalty-max"
                        type="number"
                        min={0}
                        step={1}
                        required
                        value={draft.configuration.penalties.maximumPreviousAssistance}
                        onChange={(event) => updatePenalty('maximumPreviousAssistance', Number(event.target.value))}
                      />
                    </div>
                  </div>

                  {showThresholdsError && validation.thresholds && (
                    <p id={thresholdErrorId} className="cc-field__error" role="alert">
                      <TriangleAlert size={15} aria-hidden="true" />
                      <span>{validation.thresholds}</span>
                    </p>
                  )}
                </fieldset>
              </div>

              <aside className="cc-policy-editor__aside">
                <fieldset className="cc-policy-card cc-policy-fieldset cc-policy-publish-card">
                  <legend>3. Version metadata & publish</legend>

                  <div className="cc-policy-field">
                    <label htmlFor="policy-version-code">Version code</label>
                    <span id={versionHintId} className="cc-policy-field__hint">
                      Unique code (3–41 chars, e.g. need-index-v2). Past versions stay archived.
                    </span>
                    <input
                      ref={versionInputRef}
                      id="policy-version-code"
                      name="version"
                      type="text"
                      required
                      pattern="^[A-Za-z0-9][A-Za-z0-9._-]{2,40}$"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className={showVersionError ? 'is-field-invalid' : ''}
                      aria-describedby={showVersionError ? `${versionHintId} ${versionErrorId}` : versionHintId}
                      aria-invalid={showVersionError ? 'true' : 'false'}
                      value={draft.version}
                      onBlur={() => markTouched('version')}
                      onChange={(event) => setDraft((prev) => (prev ? { ...prev, version: event.target.value } : prev))}
                    />
                    {showVersionError && validation.version && (
                      <p id={versionErrorId} className="cc-field__error" role="alert">
                        <TriangleAlert size={15} aria-hidden="true" />
                        <span>{validation.version}</span>
                      </p>
                    )}
                  </div>

                  <div className="cc-policy-field">
                    <label htmlFor="policy-display-name">Policy name</label>
                    <input
                      id="policy-display-name"
                      name="name"
                      type="text"
                      required
                      minLength={3}
                      maxLength={100}
                      className={showNameError ? 'is-field-invalid' : ''}
                      aria-describedby={showNameError ? nameErrorId : undefined}
                      aria-invalid={showNameError ? 'true' : 'false'}
                      value={draft.name}
                      onBlur={() => markTouched('name')}
                      onChange={(event) => setDraft((prev) => (prev ? { ...prev, name: event.target.value } : prev))}
                    />
                    {showNameError && validation.name && (
                      <p id={nameErrorId} className="cc-field__error" role="alert">
                        <TriangleAlert size={15} aria-hidden="true" />
                        <span>{validation.name}</span>
                      </p>
                    )}
                  </div>

                  <div className="cc-policy-diff">
                    <h3>Changes from {policy.version}</h3>
                    {changesFromActive.length === 0 ? (
                      <p className="cc-policy-diff__none">
                        Identical parameters to active version (you can still tag a new release or tweak any weight/threshold).
                      </p>
                    ) : (
                      <ul>
                        {changesFromActive.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <button type="submit" className="cc-btn cc-btn--primary cc-btn--block" disabled={saving}>
                    {saving ? 'Publishing version…' : 'Publish and activate version'}
                  </button>
                </fieldset>
              </aside>
            </form>
          )}
        </div>
      )}

      {!loading && policy && tab === 'history' && (
        <section className="cc-policy-history" aria-label="Published policy versions">
          {history.map((item) => {
            const runs = item._count?.vettingRuns;
            return (
              <article key={item.version} className={`cc-policy-card cc-policy-history-item${item.active ? ' is-active' : ''}`}>
                <div className="cc-policy-history-item__top">
                  <div>
                    <div className="cc-policy-history-item__badges">
                      <strong className="cc-policy-history-item__version">{item.version}</strong>
                      <span className={`cc-policy-badge ${item.active ? 'cc-policy-badge--active' : 'cc-policy-badge--archived'}`}>
                        {item.active ? 'Active' : 'Archived'}
                      </span>
                      {typeof runs === 'number' && (
                        <span className="cc-policy-runs">{runs} vetting {runs === 1 ? 'run' : 'runs'}</span>
                      )}
                    </div>
                    <h2 className="cc-policy-history-item__name">{item.name}</h2>
                    <p className="cc-policy-card__sub">Published {formatDate(item.createdAt)}</p>
                  </div>

                  {canManage && (
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      onClick={() => cloneIntoDraft(item)}
                    >
                      <Copy size={14} strokeWidth={2} aria-hidden="true" />
                      Use as draft
                    </button>
                  )}
                </div>

                <div className="cc-policy-history-item__meta">
                  <span>
                    Verified: <strong>≥ {item.configuration.thresholds.verifiedScore}</strong>
                  </span>
                  <span>
                    Manual review: <strong>≥ {item.configuration.thresholds.manualReviewScore}</strong>
                  </span>
                  {FACTOR_META.map((factor) => (
                    <span key={factor.key}>
                      {factor.shortLabel}: <strong>{item.configuration.weights[factor.key]}</strong>
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </section>
      )}
    </main>
  );
}
