const SkeletonItem = () => (
  <div className="flex items-center justify-between gap-3 px-4 py-3.5">
    <div className="flex min-w-0 flex-1 items-center gap-3.5">
      <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-[14px]" />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="skeleton-shimmer h-4 w-28 rounded-md" />
        <div className="skeleton-shimmer h-3 w-20 rounded-md" />
      </div>
    </div>
    <div className="skeleton-shimmer h-4 w-16 shrink-0 rounded-md" />
  </div>
);

export default SkeletonItem;
