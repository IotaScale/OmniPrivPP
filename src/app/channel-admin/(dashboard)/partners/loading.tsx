import { PageSkeleton } from '@/components/ui/page-skeleton';

// Shown immediately on navigation while the page renders on the server.
export default function Loading() {
  return <PageSkeleton />;
}
