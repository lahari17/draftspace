import type { DocumentRole } from '../api/types';

const STYLES: Record<DocumentRole, { label: string; className: string }> = {
  owner: { label: 'Owner', className: 'bg-slate-100 text-slate-700' },
  editor: { label: 'Can edit', className: 'bg-blue-50 text-blue-700' },
  viewer: { label: 'View only', className: 'bg-amber-50 text-amber-800' },
};

export function RoleBadge({ role }: { role: DocumentRole }) {
  const { label, className } = STYLES[role];
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>{label}</span>
  );
}
