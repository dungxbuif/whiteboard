import { Bot, Code2, ImagePlus, Loader2, MessageCircle, WandSparkles } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SceneContent } from "@/store/scene-store";
import useAIStore from "@/store/ai-store";
import type { FigurePreview } from "@/store/ai-store";

interface AICommandPanelProps {
  scene: SceneContent;
  onApplyDiagram: (scene: SceneContent) => void;
  embedded?: boolean;
  canEdit: boolean;
}

export function AICommandPanel({ scene, onApplyDiagram, embedded = false, canEdit }: AICommandPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | undefined>();
  const [preview, setPreview] = useState<(FigurePreview & { sceneSnapshot: string }) | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const isLoading = useAIStore((state) => state.isLoading);
  const error = useAIStore((state) => state.error);
  const result = useAIStore((state) => state.result);
  const runChat = useAIStore((state) => state.runChat);
  const generateDiagram = useAIStore((state) => state.generateDiagram);
  const toCode = useAIStore((state) => state.toCode);
  const planFigure = useAIStore((state) => state.planFigure);
  const snapshot = JSON.stringify([scene.elements, scene.files, scene.presentationOrder]);

  const readImage = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImageDataUrl(typeof reader.result === "string" ? reader.result : undefined);
    reader.readAsDataURL(file);
  };

  return (
    <aside className={embedded ? 'w-full' : 'absolute bottom-4 left-4 z-10 w-[calc(100vw-2rem)] max-w-[420px] rounded-lg border bg-card/95 p-3 shadow-lg backdrop-blur'} aria-label="AI command panel">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Bot size={16} aria-hidden="true" /> AI assistant</div>
      <div className="flex gap-2">
        <Input aria-label="AI prompt" onChange={(event) => setPrompt(event.target.value)} placeholder="Describe a diagram or ask about this board" value={prompt} />
        <Button aria-label="Attach image" onClick={() => fileInput.current?.click()} size="icon" type="button" variant="outline"><ImagePlus size={16} aria-hidden="true" /></Button>
        <input ref={fileInput} accept="image/*" className="hidden" onChange={(event) => readImage(event.target.files?.[0])} type="file" />
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button disabled={isLoading || !prompt.trim()} onClick={() => void runChat(prompt, imageDataUrl)} size="sm" type="button" variant="outline"><MessageCircle size={14} aria-hidden="true" /> Ask</Button>
        <Button disabled={isLoading || !prompt.trim()} onClick={async () => { const generated = await generateDiagram(prompt, imageDataUrl); if (generated) onApplyDiagram(generated); }} size="sm" type="button"><WandSparkles size={14} aria-hidden="true" /> Diagram</Button>
        <Button disabled={isLoading || !prompt.trim()} onClick={() => void toCode(prompt, scene)} size="sm" type="button" variant="secondary"><Code2 size={14} aria-hidden="true" /> Code</Button>
        <Button disabled={isLoading || !prompt.trim() || !canEdit} onClick={async () => { setPreview(null); const next = await planFigure(prompt); if (next) setPreview({ ...next, sceneSnapshot: snapshot }); }} size="sm" type="button" variant="outline"><WandSparkles size={14} aria-hidden="true" /> Plan figure</Button>
        {isLoading ? <Loader2 className="animate-spin self-center text-muted-foreground" size={16} aria-label="Loading" /> : null}
      </div>
      {error ? <p className="mt-2 text-xs text-destructive" role="alert">{error}</p> : null}
      {preview ? <div className="mt-3 rounded border p-2 text-sm" data-testid="figure-preview"><p>Native {preview.preset}: {preview.scene.elements.length} editable elements</p><p className="text-xs text-muted-foreground">Review the plan before adding it to this board.</p><div className="mt-2 flex gap-2"><Button disabled={!canEdit || snapshot !== preview.sceneSnapshot} onClick={() => { onApplyDiagram(preview.scene); setPreview(null); }} size="sm" type="button">Apply to board</Button><Button onClick={() => setPreview(null)} size="sm" type="button" variant="outline">Discard</Button></div>{snapshot !== preview.sceneSnapshot ? <p className="text-xs" role="status">Board changed; plan again to apply.</p> : null}</div> : null}
      {result ? <pre className="mt-3 max-h-44 overflow-auto rounded bg-muted p-2 text-xs whitespace-pre-wrap" data-testid="ai-result">{typeof result.content === "string" ? result.content : JSON.stringify(result.content, null, 2)}</pre> : null}
    </aside>
  );
}
