import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  FileAudio,
  MapPin,
  Mic,
  MicOff,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Truck,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  resolveOrchestratorAssetUrl,
  type LiveIncident,
  type PipelineStageStatus,
} from '../../api/orchestrator';
import { colors, getStatusColor } from '../../constants/colors';
import { useCityStore } from '../../store/cityStore';
import { useLivePipelineStore } from '../../store/livePipelineStore';

const STAGE_STEPS = [
  { key: 'call', label: 'Call', matches: ['call_connected'] },
  { key: 'record', label: 'Record', matches: ['recording_started', 'recording_saved'] },
  { key: 'whisper', label: 'Whisper', matches: ['transcription_started', 'transcription_completed'] },
  { key: 'verify', label: 'Verify', matches: ['verification_started', 'verification_completed'] },
  { key: 'camera', label: 'Camera', matches: ['camera_verification_started', 'camera_verification_completed'] },
  { key: 'dispatch', label: 'Dispatch', matches: ['resource_selected', 'dispatch_completed'] },
] as const;

function resolveStepStatus(
  incident: LiveIncident | undefined,
  matches: readonly string[],
): PipelineStageStatus {
  if (!incident) return 'pending';
  const statuses = matches.map((m) => incident.stage_statuses[m] ?? 'pending');
  if (statuses.includes('failed')) return 'failed';
  if (statuses.includes('started') && !statuses.every((s) => s === 'completed')) return 'started';
  if (statuses[statuses.length - 1] === 'completed') return 'completed';
  if (statuses.includes('skipped')) return 'skipped';
  if (statuses.includes('completed')) return 'started';
  return 'pending';
}

function stageTone(status: PipelineStageStatus): string {
  switch (status) {
    case 'completed':
      return colors.success;
    case 'started':
      return colors.amber;
    case 'failed':
      return colors.danger;
    case 'skipped':
      return colors.textDim;
    default:
      return colors.textSecondary;
  }
}

function formatTraceTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 19);
  }
}

export interface LivePipelinePanelViewProps {
  connectionStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  health: {
    phone: { phoneNumber: string };
    dispatch: { availableResources: number };
  } | null;
  incidents: LiveIncident[];
  activeIncidentId: string | null;
  traceFeed: import('../../api/orchestrator').LiveTraceEvent[];
  onSelectIncident: (id: string) => void;
  onApproveIncident: (id: string) => Promise<void> | void;
  onRejectIncident: (id: string) => Promise<void> | void;
  onReleaseUnit: (id: string) => Promise<void> | void;
  onSyncFromRest: () => Promise<void> | void;
  onUploadCallAudio: (
    file: Blob,
    options?: {
      filename?: string;
      callerNumber?: string;
      city?: string;
      durationSeconds?: number;
      languageHint?: string;
    },
  ) => Promise<LiveIncident>;
  city: string;
}

export function LivePipelinePanel() {
  const connectionStatus = useLivePipelineStore((s) => s.connectionStatus);
  const health = useLivePipelineStore((s) => s.health);
  const incidents = useLivePipelineStore((s) => s.incidents);
  const activeIncidentId = useLivePipelineStore((s) => s.activeIncidentId);
  const traceFeed = useLivePipelineStore((s) => s.traceFeed);
  const selectIncident = useLivePipelineStore((s) => s.selectIncident);
  const approveIncident = useLivePipelineStore((s) => s.approveIncident);
  const rejectIncident = useLivePipelineStore((s) => s.rejectIncident);
  const releaseUnit = useLivePipelineStore((s) => s.releaseUnit);
  const syncFromRest = useLivePipelineStore((s) => s.syncFromRest);
  const uploadCallAudio = useLivePipelineStore((s) => s.uploadCallAudio);
  const city = useCityStore((s) => s.city);

  useEffect(() => {
    useLivePipelineStore.getState().connect();
    return () => {
      // Keep WS alive across route transitions; disconnect only if needed manually.
    };
  }, []);

  return (
    <LivePipelinePanelView
      connectionStatus={connectionStatus}
      health={health}
      incidents={incidents}
      activeIncidentId={activeIncidentId}
      traceFeed={traceFeed}
      onSelectIncident={selectIncident}
      onApproveIncident={approveIncident}
      onRejectIncident={rejectIncident}
      onReleaseUnit={releaseUnit}
      onSyncFromRest={syncFromRest}
      onUploadCallAudio={uploadCallAudio}
      city={city}
    />
  );
}

export function LivePipelinePanelView({
  connectionStatus,
  health,
  incidents,
  activeIncidentId,
  traceFeed,
  onSelectIncident: selectIncident,
  onApproveIncident: approveIncident,
  onRejectIncident: rejectIncident,
  onReleaseUnit: releaseUnit,
  onSyncFromRest: syncFromRest,
  onUploadCallAudio: uploadCallAudio,
  city,
}: LivePipelinePanelViewProps) {
  const [isRecordingMic, setIsRecordingMic] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeIncident =
    incidents.find((inc) => inc.incident_id === activeIncidentId) ?? incidents[0];

  const activeTraces = activeIncident
    ? traceFeed.filter((ev) => ev.incident_id === activeIncident.incident_id)
    : traceFeed;

  const displayedTraces = (activeTraces.length > 0 ? activeTraces : activeIncident?.trace ?? [])
    .slice(-12)
    .reverse();

  const audioPlaybackUrl = resolveOrchestratorAssetUrl(activeIncident?.audio_url);

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setIsUploading(true);
    try {
      await uploadCallAudio(file, {
        filename: file.name,
        callerNumber: '+92-300-5550142',
        city,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Audio upload failed');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const toggleMicRecording = async () => {
    setUploadError(null);
    if (isRecordingMic) {
      mediaRecorderRef.current?.stop();
      setIsRecordingMic(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setUploadError('Browser microphone API unavailable');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recordStartRef.current = Date.now();
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationSeconds = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setIsUploading(true);
        try {
          await uploadCallAudio(blob, {
            filename: `mic_call_${Date.now()}.webm`,
            callerNumber: '+92-300-MIC-CALL',
            city,
            durationSeconds,
          });
        } catch (err) {
          setUploadError(err instanceof Error ? err.message : 'Mic audio upload failed');
        } finally {
          setIsUploading(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingMic(true);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Microphone permission denied');
    }
  };

  const wsBadgeColor =
    connectionStatus === 'connected'
      ? colors.success
      : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
        ? colors.amber
        : colors.danger;

  return (
    <aside
      aria-label="Live Agentic Pipeline and Trace Panel"
      className="hidden desktop:flex absolute left-3 top-14 bottom-3 z-20 w-[392px] flex-col overflow-hidden rounded-xl border"
      style={{
        background: 'rgba(12,12,12,0.95)',
        borderColor: colors.borderStrong,
        boxShadow: '0 18px 60px rgba(0,0,0,0.48)',
        backdropFilter: 'blur(22px)',
        WebkitBackdropFilter: 'blur(22px)',
      }}
    >
      {/* Header + WebSocket Status */}
      <header className="border-b px-3.5 py-2.5" style={{ borderColor: colors.borderDefault }}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Activity size={15} style={{ color: colors.amber, flexShrink: 0 }} />
            <span className="text-xs font-semibold uppercase tracking-wide truncate" style={{ color: colors.amber }}>
              Live Agentic Pipeline
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase"
              style={{
                background: `${wsBadgeColor}1a`,
                color: wsBadgeColor,
                border: `1px solid ${wsBadgeColor}40`,
              }}
            >
              {connectionStatus === 'connected' ? <Wifi size={10} /> : <WifiOff size={10} />}
              {connectionStatus === 'connected' ? 'WS LIVE' : connectionStatus}
            </span>
            <button
              type="button"
              onClick={() => void syncFromRest()}
              title="Sync latest state from orchestrator"
              className="rounded-md p-1 transition-colors"
              style={{ background: colors.raised, color: colors.textSecondary }}
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]" style={{ color: colors.textSecondary }}>
          <span className="flex items-center gap-1.5 truncate">
            <PhoneCall size={11} style={{ color: colors.info }} />
            Inbound Line: <strong style={{ color: colors.textPrimary }}>{health?.phone.phoneNumber ?? '+1-555-CIRO-PAK'}</strong>
          </span>
          <span className="text-[10px]" style={{ color: colors.textDim }}>
            {health ? `${health.dispatch.availableResources} ready` : 'Offline'}
          </span>
        </div>

        {/* Recent calls selector */}
        {incidents.length > 0 && (
          <div className="mt-2 flex gap-1.5 overflow-x-auto hide-scrollbar">
            {incidents.slice(0, 5).map((inc) => {
              const selected = inc.incident_id === activeIncident?.incident_id;
              return (
                <button
                  key={inc.incident_id}
                  type="button"
                  onClick={() => selectIncident(inc.incident_id)}
                  className="shrink-0 rounded-md px-2 py-1 text-[10px] font-semibold transition-all"
                  style={{
                    background: selected ? colors.amberMuted : colors.raised,
                    color: selected ? colors.amber : colors.textSecondary,
                    border: `1px solid ${selected ? colors.borderAmber : colors.borderSubtle}`,
                  }}
                >
                  {inc.caller_number} · {inc.city}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* 5-Stage Live Stepper */}
      <section className="grid grid-cols-6 gap-1 border-b px-3 py-2" style={{ borderColor: colors.borderSubtle }}>
        {STAGE_STEPS.map((step) => {
          const st = resolveStepStatus(activeIncident, step.matches);
          const color = stageTone(st);
          return (
            <div
              key={step.key}
              className="rounded-lg px-1.5 py-1.5 text-center border"
              style={{
                background: st === 'started' ? colors.amberMuted : colors.raised,
                borderColor: st === 'started' ? colors.borderAmber : colors.borderSubtle,
              }}
            >
              <div className="text-[10px] font-semibold truncate" style={{ color }}>
                {step.label}
              </div>
              <div className="mt-0.5 text-[9px] uppercase" style={{ color: colors.textDim }}>
                {st}
              </div>
            </div>
          );
        })}
      </section>

      {/* Main Scrollable Content: Call + Transcript + Verification + Dispatch + Always-Visible Trace */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5 hide-scrollbar">
        {!activeIncident ? (
          <div className="rounded-lg border p-3 text-xs space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
            <div className="font-semibold" style={{ color: colors.textPrimary }}>
              Waiting for incoming emergency call...
            </div>
            <p className="leading-relaxed" style={{ color: colors.textSecondary }}>
              Place a call to <span style={{ color: colors.amber }}>{health?.phone.phoneNumber ?? 'the Twilio/SIP number'}</span> or send audio via the SIP/Mic bridge below. Every stage will appear live without refreshing.
            </p>
          </div>
        ) : (
          <>
            {/* Call & Recording Card */}
            <div className="rounded-lg border p-2.5 space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: colors.info }}>
                  <FileAudio size={12} />
                  Call & Automatic Recording
                </span>
                <span className="text-[10px] uppercase font-semibold" style={{ color: colors.textSecondary }}>
                  {activeIncident.status.replace('_', ' ')}
                </span>
              </div>
              <div className="text-xs font-medium" style={{ color: colors.textPrimary }}>
                {activeIncident.title}
              </div>
              <div className="flex items-center justify-between text-[10px]" style={{ color: colors.textDim }}>
                <span>Caller: {activeIncident.caller_number}</span>
                <span>City: {activeIncident.city.toUpperCase()}</span>
              </div>
              {audioPlaybackUrl && (
                <div className="pt-1">
                  <div className="flex items-center gap-1 text-[10px] mb-1" style={{ color: colors.success }}>
                    <Volume2 size={11} />
                    Saved recording playback
                  </div>
                  <audio controls src={audioPlaybackUrl} className="w-full h-7" />
                </div>
              )}
            </div>

            {/* Whisper Transcript Card */}
            <div className="rounded-lg border p-2.5 space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold" style={{ color: colors.amber }}>
                  Whisper Transcript (Urdu + English)
                </span>
                {activeIncident.language && (
                  <span
                    className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                    style={{ background: colors.amberMuted, color: colors.amber }}
                  >
                    {activeIncident.language}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed" style={{ color: activeIncident.transcript ? colors.textPrimary : colors.textDim }}>
                {activeIncident.transcript ?? 'Awaiting automatic Whisper transcription...'}
              </p>
            </div>

            {/* Verification Agent Card */}
            <div className="rounded-lg border p-2.5 space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: colors.textPrimary }}>
                  {activeIncident.verification_status === 'pass' ? (
                    <ShieldCheck size={13} style={{ color: colors.success }} />
                  ) : (
                    <ShieldAlert size={13} style={{ color: activeIncident.verification_status === 'fail' ? colors.danger : colors.warning }} />
                  )}
                  Zaryab Verification Agent
                </span>
                <span
                  className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                  style={{
                    background:
                      activeIncident.verification_status === 'pass'
                        ? 'rgba(52,211,153,0.16)'
                        : activeIncident.verification_status === 'fail' || activeIncident.verification_status === 'error'
                          ? 'rgba(248,113,113,0.16)'
                          : colors.amberMuted,
                    color:
                      activeIncident.verification_status === 'pass'
                        ? colors.success
                        : activeIncident.verification_status === 'fail' || activeIncident.verification_status === 'error'
                          ? colors.danger
                          : colors.amber,
                  }}
                >
                  {activeIncident.verification_status.toUpperCase()}
                  {activeIncident.verification_score !== null && activeIncident.verification_score !== undefined
                    ? ` · ${Math.round(activeIncident.verification_score * 100)}%`
                    : ''}
                </span>
              </div>

              {activeIncident.verification_score !== null && activeIncident.verification_score !== undefined && (
                <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ background: colors.overlay }}>
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${Math.round(activeIncident.verification_score * 100)}%`,
                      background: activeIncident.verification_status === 'pass' ? colors.success : colors.danger,
                    }}
                  />
                </div>
              )}

              <p className="text-[11px] leading-snug" style={{ color: colors.textSecondary }}>
                {activeIncident.verification_reasoning ?? 'Pending verification scoring...'}
              </p>

              {activeIncident.verification_flags.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {activeIncident.verification_flags.map((flag) => (
                    <span
                      key={flag}
                      className="rounded px-1.5 py-0.5 text-[9px] font-semibold"
                      style={{ background: 'rgba(248,113,113,0.14)', color: colors.danger }}
                    >
                      {flag}
                    </span>
                  ))}
                </div>
              )}

              {activeIncident.status === 'awaiting_approval' && (
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void approveIncident(activeIncident.incident_id)}
                    className="flex-1 flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold"
                    style={{ background: 'rgba(52,211,153,0.18)', color: colors.success, border: '1px solid rgba(52,211,153,0.35)' }}
                  >
                    <CheckCircle2 size={13} />
                    Approve Dispatch
                  </button>
                  <button
                    type="button"
                    onClick={() => void rejectIncident(activeIncident.incident_id)}
                    className="flex items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{ background: 'rgba(248,113,113,0.16)', color: colors.danger, border: '1px solid rgba(248,113,113,0.35)' }}
                  >
                    <XCircle size={13} />
                    Reject
                  </button>
                </div>
              )}
            </div>

            {/* Camera Verification Card (Zaryab's proposal 3.6) */}
            {activeIncident.camera_checked && (
              <div className="rounded-lg border p-2.5 space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: colors.textPrimary }}>
                    <Camera size={13} style={{ color: colors.amber }} />
                    {activeIncident.camera_label ?? 'Nearest CCTV Camera'}
                    {activeIncident.camera_distance_km !== null && activeIncident.camera_distance_km !== undefined && (
                      <span style={{ color: colors.textDim }}>· {activeIncident.camera_distance_km.toFixed(2)} km</span>
                    )}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      background: activeIncident.camera_flagged_type && activeIncident.camera_flagged_type !== 'none' ? 'rgba(248,113,113,0.16)' : colors.overlay,
                      color: activeIncident.camera_flagged_type && activeIncident.camera_flagged_type !== 'none' ? colors.danger : colors.textDim,
                    }}
                  >
                    {(activeIncident.camera_flagged_type ?? 'none').replace('_', ' ')}
                    {activeIncident.camera_confidence !== null && activeIncident.camera_confidence !== undefined
                      ? ` · ${Math.round(activeIncident.camera_confidence * 100)}%`
                      : ''}
                  </span>
                </div>

                {activeIncident.camera_annotated_image_b64 && (
                  <img
                    src={`data:image/png;base64,${activeIncident.camera_annotated_image_b64}`}
                    alt="Annotated camera frame with computer-vision bounding boxes"
                    className="w-full rounded-md border"
                    style={{ borderColor: colors.borderSubtle }}
                  />
                )}

                <p className="text-[11px] leading-snug" style={{ color: colors.textSecondary }}>
                  {activeIncident.camera_notes ?? 'No notes.'}
                </p>

                {activeIncident.camera_people_count !== null && activeIncident.camera_people_count !== undefined && activeIncident.camera_people_count > 0 && (
                  <div className="text-[10px]" style={{ color: colors.textDim }}>
                    {activeIncident.camera_people_count} person-shaped figure(s) detected
                  </div>
                )}

                <p className="text-[9px] leading-snug" style={{ color: colors.textDim }}>
                  Detections are classical computer-vision heuristics plus a pretrained person
                  detector, not a trained deep-learning model, and always require human review
                  before acting. See camera-verification/README.md.
                </p>
              </div>
            )}

            {/* Nearest Resource & Route Dispatch Card */}
            <div className="rounded-lg border p-2.5 space-y-1.5" style={{ background: colors.raised, borderColor: colors.borderSubtle }}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: colors.textPrimary }}>
                  <Truck size={13} style={{ color: colors.amber }} />
                  Nearest Unit Dispatch
                </span>
                {activeIncident.selected_resource_id && (
                  <span className="text-[10px] font-semibold uppercase" style={{ color: getStatusColor('en_route') }}>
                    en_route
                  </span>
                )}
              </div>

              {activeIncident.selected_resource_label ? (
                <>
                  <div className="text-xs font-semibold" style={{ color: colors.textPrimary }}>
                    {activeIncident.selected_resource_label}
                  </div>
                  <div className="flex items-center justify-between text-[11px]" style={{ color: colors.textSecondary }}>
                    <span className="flex items-center gap-1">
                      <MapPin size={11} style={{ color: colors.info }} />
                      {activeIncident.location.label}
                    </span>
                    <span>
                      {activeIncident.distance_km?.toFixed(2) ?? '?'} km · ETA {activeIncident.eta_minutes ?? '?'}m
                    </span>
                  </div>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => selectIncident(activeIncident.incident_id)}
                      className="flex-1 rounded-md py-1 text-[11px] font-semibold"
                      style={{ background: colors.overlay, color: colors.amber }}
                    >
                      Focus on Map
                    </button>
                    <button
                      type="button"
                      onClick={() => void releaseUnit(activeIncident.selected_resource_id!)}
                      className="rounded-md px-2.5 py-1 text-[11px] font-semibold"
                      style={{ background: colors.overlay, color: colors.textSecondary }}
                    >
                      Release Unit
                    </button>
                  </div>
                </>
              ) : (
                <div className="text-[11px]" style={{ color: colors.textDim }}>
                  {activeIncident.status === 'flagged_rejected'
                    ? 'Dispatch blocked — report flagged or rejected by verification agent.'
                    : activeIncident.status === 'pending_verification'
                      ? 'Dispatch halted — verification agent unavailable.'
                      : 'Awaiting verification pass before nearest-unit selection.'}
                </div>
              )}
            </div>
          </>
        )}

        {/* Always-Visible Live Trace Log */}
        <div className="rounded-lg border p-2.5 space-y-2" style={{ background: colors.base, borderColor: colors.borderDefault }}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: colors.amber }}>
              <Clock size={12} />
              Live Pipeline Trace
            </span>
            <span className="text-[10px]" style={{ color: colors.textDim }}>
              {displayedTraces.length} events
            </span>
          </div>

          {displayedTraces.length === 0 ? (
            <div className="text-[11px] py-2" style={{ color: colors.textDim }}>
              Stage timestamps and outputs appear here live as each agent fires.
            </div>
          ) : (
            <div className="space-y-1.5">
              {displayedTraces.map((ev) => {
                const c = stageTone(ev.status);
                return (
                  <div
                    key={ev.id}
                    className="rounded-md border px-2 py-1.5"
                    style={{ background: colors.raised, borderColor: colors.borderSubtle }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold truncate" style={{ color: c }}>
                        {ev.title}
                      </span>
                      <span className="text-[9px] font-mono shrink-0" style={{ color: colors.textDim }}>
                        {formatTraceTime(ev.timestamp)}
                      </span>
                    </div>
                    {ev.key_output && (
                      <div className="mt-0.5 text-[11px] font-medium leading-snug break-words" style={{ color: colors.textPrimary }}>
                        {ev.key_output}
                      </div>
                    )}
                    <div className="mt-0.5 text-[10px] leading-snug" style={{ color: colors.textSecondary }}>
                      {ev.summary}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* SIP / Mic Audio Bridge Footer for Live Testing without PSTN */}
      <footer className="border-t px-3 py-2 space-y-1.5" style={{ borderColor: colors.borderSubtle, background: colors.base }}>
        <div className="flex items-center justify-between text-[10px]" style={{ color: colors.textDim }}>
          <span>SIP / Audio Webhook Input</span>
          {isUploading && <span style={{ color: colors.amber }}>Uploading to pipeline...</span>}
        </div>
        {uploadError && (
          <div className="flex items-center gap-1 text-[10px]" style={{ color: colors.danger }}>
            <AlertTriangle size={11} />
            {uploadError}
          </div>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void toggleMicRecording()}
            disabled={isUploading}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold"
            style={{
              background: isRecordingMic ? 'rgba(248,113,113,0.18)' : colors.raised,
              color: isRecordingMic ? colors.danger : colors.textPrimary,
              border: `1px solid ${isRecordingMic ? 'rgba(248,113,113,0.4)' : colors.borderDefault}`,
            }}
          >
            {isRecordingMic ? <MicOff size={13} /> : <Mic size={13} style={{ color: colors.amber }} />}
            {isRecordingMic ? 'Stop & Send Call' : 'Speak Incident (Mic)'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
            style={{
              background: colors.raised,
              color: colors.textSecondary,
              border: `1px solid ${colors.borderDefault}`,
            }}
          >
            <Upload size={12} />
            Audio File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.webm,.ogg"
            onChange={(e) => void handleFileUpload(e)}
            className="hidden"
          />
        </div>
      </footer>
    </aside>
  );
}

export function MobileLivePipelineBanner() {
  const connectionStatus = useLivePipelineStore((s) => s.connectionStatus);
  const incidents = useLivePipelineStore((s) => s.incidents);
  const activeIncidentId = useLivePipelineStore((s) => s.activeIncidentId);
  const traceFeed = useLivePipelineStore((s) => s.traceFeed);

  const activeIncident =
    incidents.find((inc) => inc.incident_id === activeIncidentId) ?? incidents[0];
  const latestTrace = (activeIncident
    ? traceFeed.filter((ev) => ev.incident_id === activeIncident.incident_id)
    : traceFeed).slice(-1)[0];

  return (
    <div
      className="desktop:hidden absolute top-4 left-2 right-2 z-20 rounded-xl border px-3 py-2"
      style={{
        background: 'rgba(12,12,12,0.94)',
        borderColor: colors.borderStrong,
        backdropFilter: 'blur(18px)',
      }}
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold" style={{ color: colors.amber }}>
          <Activity size={12} />
          LIVE PIPELINE
        </span>
        <span style={{ color: connectionStatus === 'connected' ? colors.success : colors.warning }}>
          {connectionStatus.toUpperCase()}
        </span>
      </div>
      <div className="mt-1 text-xs font-medium truncate" style={{ color: colors.textPrimary }}>
        {activeIncident ? activeIncident.title : 'Waiting for incoming emergency call...'}
      </div>
      {latestTrace && (
        <div className="mt-0.5 text-[10px] truncate" style={{ color: colors.textSecondary }}>
          [{formatTraceTime(latestTrace.timestamp)}] {latestTrace.title}: {latestTrace.key_output || latestTrace.summary}
        </div>
      )}
    </div>
  );
}
