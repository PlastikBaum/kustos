export function PathDisplay({ path, className }: { path: string; className?: string }) {
  return (
    <span className={className ? `k-path ${className}` : "k-path"} title={path}>
      {path}
    </span>
  );
}
