import {
  environmentColor,
  environmentLabel,
  readableTextColor,
  useConnectionMeta,
  type ConnectionMeta,
} from "../utils/connectionMeta";

/** Small colored environment tag (DEV / TEST / PROD). Renders nothing without metadata. */
export function EnvTag({ meta }: { meta: ConnectionMeta | undefined }) {
  if (!meta) return null;
  const color = environmentColor(meta);
  return (
    <span
      className="env-tag"
      data-env={meta.environment}
      style={{ background: color, color: readableTextColor(color) }}
      title={`Ambiente: ${environmentLabel(meta.environment)}`}
    >
      {environmentLabel(meta.environment)}
    </span>
  );
}

/** Same tag, looked up (and kept live) by connection id. */
export function ConnectionEnvTag({ connectionId }: { connectionId: string | null | undefined }) {
  return <EnvTag meta={useConnectionMeta(connectionId)} />;
}

/** Small dot in the connection's environment color, for editor tabs. Nothing without metadata. */
export function ConnectionEnvDot({ connectionId }: { connectionId: string | null | undefined }) {
  const meta = useConnectionMeta(connectionId);
  if (!meta) return null;
  return (
    <span
      className="tab-env-dot"
      data-env={meta.environment}
      style={{ background: environmentColor(meta) }}
      aria-label={`Ambiente: ${environmentLabel(meta.environment)}`}
    />
  );
}

export default EnvTag;
