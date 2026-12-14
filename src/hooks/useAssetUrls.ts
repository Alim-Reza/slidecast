import { useEffect, useState } from 'react';

/** Object URLs for every asset blob; revoked when the blob set changes. */
export function useAssetUrls(blobs: Map<string, Blob>, version: number): Map<string, string> {
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const next = new Map<string, string>();
    for (const [id, blob] of blobs) next.set(id, URL.createObjectURL(blob));
    setUrls(next);
    return () => {
      for (const u of next.values()) URL.revokeObjectURL(u);
    };
  }, [blobs, version]);
  return urls;
}
