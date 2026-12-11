import { useState, useMemo, useEffect } from 'react';
import { apiFetch as fetch } from '../lib/apiAuthFetch';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loader2, CheckCircle2, AlertCircle, Image as ImageIcon } from 'lucide-react';
import { generateImage } from '../services/imageService';
import { NOVEL_THEMES } from '../data/thematicBackgrounds';
import { NOVELS_METADATA } from '../data/novels/metadata';
import { loadNovelThemes } from '../lib/thematicBackgroundsLoader';
import { subscribeCatalogHydration } from '../lib/catalogDataLoader';

function buildDynamicBackgroundCategories(novelId: string): Record<string, string> {
  const metadata = NOVELS_METADATA.find((n) => n.id === novelId);
  const title = metadata?.title || novelId.replace(/-/g, ' ');
  const authorPhrase = metadata?.author ? ` by ${metadata.author}` : '';
  const stylePrompt =
    metadata?.stylePrompt || 'Atmospheric painterly illustration, rich lighting, high detail.';

  const themeEntries = NOVEL_THEMES[novelId] || NOVEL_THEMES['generic'] || { default: '' };
  const categories: Record<string, string> = {};

  for (const key of Object.keys(themeEntries)) {
    const label = key === 'default' ? 'primary iconic setting' : key.replace(/_/g, ' ');
    categories[key] = `Atmospheric empty environmental background from "${title}"${authorPhrase}, depicting ${label}. ${stylePrompt} Scenic composition with no embedded text or UI elements.`;
  }

  if (Object.keys(categories).length === 0) {
    categories.default = `Atmospheric environmental background from "${title}"${authorPhrase}. ${stylePrompt}`;
  }

  return categories;
}

export function ImageGenerator({
  novelId,
  onComplete,
  isDarkMode = true,
}: {
  novelId: string;
  onComplete?: () => void;
  isDarkMode?: boolean;
}) {
  const [status, setStatus] = useState<Record<string, 'idle' | 'generating' | 'saving' | 'done' | 'error'>>({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [themesVersion, setThemesVersion] = useState(0);

  useEffect(() => {
    const unsub = subscribeCatalogHydration(() => {
      setThemesVersion((v) => v + 1);
    });
    void loadNovelThemes().catch(() => {});
    return unsub;
  }, []);

  const categories = useMemo(
    () => buildDynamicBackgroundCategories(novelId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [novelId, themesVersion],
  );

  const addLog = (msg: string) => setLogs((prev) => [...prev, msg]);

  const generateAndSave = async (category: string, prompt: string) => {
    setStatus((prev) => ({ ...prev, [category]: 'generating' }));
    addLog(`Generating image for ${category}...`);

    try {
      const base64Data = await generateImage(prompt, { aspectRatio: '16:9' });

      setStatus((prev) => ({ ...prev, [category]: 'saving' }));
      addLog(`Saving image for ${category} to local and S3...`);

      const saveRes = await fetch('/api/save-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          base64Data,
        }),
      });

      if (!saveRes.ok) addLog(`Warning: Failed to save ${category} to local filesystem.`);

      try {
        const s3Res = await fetch('/api/s3/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: `novels/${novelId}/backgrounds/${category}.jpg`,
            base64Data,
            contentType: 'image/jpeg',
          }),
        });
        if (s3Res.ok) {
          addLog(`Successfully saved ${category} to S3.`);
          if (onComplete) onComplete();
        } else {
          const errorData = await s3Res.json().catch(() => ({ error: 'Unknown error' }));
          addLog(`Error: Failed to save ${category} to S3. Status: ${s3Res.status} - ${errorData.error || s3Res.statusText}`);
        }
      } catch (s3Error: any) {
        console.error('S3 save error:', s3Error);
        addLog(`Error saving ${category} to S3: ${s3Error.message}`);
      }

      setStatus((prev) => ({ ...prev, [category]: 'done' }));
      addLog(`Successfully completed ${category}`);
    } catch (error: any) {
      console.error(error);
      setStatus((prev) => ({ ...prev, [category]: 'error' }));
      addLog(`Error for ${category}: ${error.message}`);
    }
  };

  const runAll = async () => {
    setIsProcessing(true);
    addLog(`Clearing existing backgrounds for ${novelId} from S3 and local state...`);

    try {
      const clearRes = await fetch(`/api/s3/clear-novel?novelId=${novelId}`, { method: 'POST' });
      if (clearRes.ok) {
        addLog(`S3 storage for ${novelId} cleared successfully.`);
      } else {
        const fallbackRes = await fetch('/api/s3/clear-all', { method: 'POST' });
        if (fallbackRes.ok) {
          addLog('S3 storage cleared successfully (fallback).');
        } else {
          addLog('Warning: Failed to clear S3 storage. Continuing anyway...');
        }
      }
    } catch {
      addLog('Error clearing S3 storage. Continuing anyway...');
    }

    localStorage.removeItem('sceneBackgroundOverrides');
    localStorage.removeItem('sceneImageOverrides');
    addLog('Local storage overrides cleared.');

    for (const [category, prompt] of Object.entries(categories)) {
      await generateAndSave(category, prompt);
      await new Promise((r) => setTimeout(r, 2000));
    }
    setIsProcessing(false);
    addLog('All tasks completed. Please refresh the page to see changes.');
  };

  return (
    <Card
      className={
        isDarkMode
          ? 'p-6 bg-[#191613]/95 backdrop-blur-md border border-[#3d342b] text-[#ece6dd] shadow-2xl max-w-4xl w-full mx-auto my-8'
          : 'p-6 bg-[#decaa9]/90 backdrop-blur-md border-none text-[#21150c] shadow-xl max-w-4xl w-full mx-auto my-8'
      }
    >
      <div className="flex items-center justify-between mb-6 pr-10">
        <div className="flex items-center gap-3">
          <ImageIcon className={isDarkMode ? 'w-6 h-6 text-amber-400' : 'w-6 h-6 text-primary'} />
          <h2 className="text-2xl font-bold font-serif">Background Image Generator</h2>
        </div>
        <div className="flex gap-2">
          <Button
            onClick={runAll}
            disabled={isProcessing}
            className={
              isDarkMode
                ? 'rounded-none bg-[#d4c5b0] text-[#181512] hover:bg-[#e5d8c5]'
                : 'rounded-none'
            }
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
            Generate {Object.keys(categories).length} New Backgrounds
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {Object.keys(categories).map((cat) => (
          <div
            key={cat}
            className={
              isDarkMode
                ? 'flex items-center justify-between p-3 bg-[#211c18] rounded-lg border border-[#352c23]'
                : 'flex items-center justify-between p-3 bg-[#d7c09c] rounded-lg border border-[#b39770]'
            }
          >
            <span className="text-sm font-medium truncate mr-2">{cat}</span>
            <div className="shrink-0">
              {status[cat] === 'generating' && <Loader2 className="w-4 h-4 animate-spin text-blue-500" />}
              {status[cat] === 'saving' && <Loader2 className="w-4 h-4 animate-spin text-orange-500" />}
              {status[cat] === 'done' && <CheckCircle2 className="w-4 h-4 text-green-500" />}
              {status[cat] === 'error' && <AlertCircle className="w-4 h-4 text-red-500" />}
              {(!status[cat] || status[cat] === 'idle') && (
                <div
                  className={
                    isDarkMode
                      ? 'w-4 h-4 rounded-full border border-[#5c5042]'
                      : 'w-4 h-4 rounded-full border border-[#96784e]'
                  }
                />
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="bg-black text-green-400 p-4 rounded-lg font-mono text-xs h-48 overflow-y-auto border border-white/10">
        {logs.map((log, i) => (
          <div key={i} className="mb-1">{`> ${log}`}</div>
        ))}
        {logs.length === 0 && <div className="opacity-50">Waiting for start...</div>}
      </div>
    </Card>
  );
}
