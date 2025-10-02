"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

// ===== Pixelate Studio (client-only React component) =====
// できること:
// - 画像をドラッグ&ドロップ or クリックで選択
// - モザイクの粗さ: 小/中/大 + カスタムスライダー
// - プレビュー表示（長辺基準でフィット）
// - フル解像度でのPNGダウンロード
// - EXIFの向きに追従（createImageBitmap）
// 注意:
// - ブラウザの最大キャンバスサイズ（多くは ~16k〜32k px/辺）を超える超巨大画像は自動で縮小出力されます。
// - Next.js(App Router)で使う場合、このファイルの最上部に "use client" を付けてください。

// 粗さのプリセット(px)。値は「1ブロックのピクセル数」。
const PRESETS = {
  small: 6,
  medium: 12,
  large: 24,
} as const;

type PresetKey = keyof typeof PRESETS;

export default function PixelateStudio() {
  const [file, setFile] = useState<File | null>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [imageSize, setImageSize] = useState<{ w: number; h: number } | null>(null);
  const [preset, setPreset] = useState<PresetKey>("medium");
  const [customPixelSize, setCustomPixelSize] = useState<number>(PRESETS["medium"]);
  const [useCustom, setUseCustom] = useState<boolean>(false);
  const [bgDots, setBgDots] = useState<boolean>(true);

  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const pixelSize = useMemo(() => (useCustom ? customPixelSize : PRESETS[preset]), [useCustom, customPixelSize, preset]);

  // 画像読み込み
  async function loadFile(f: File) {
    try {
      // EXIFの向きを反映しつつデコード
      const bmp = await createImageBitmap(f, { imageOrientation: "from-image", colorSpaceConversion: "default" });
      setBitmap((old) => {
        if (old) old.close();
        return bmp;
      });
      setImageSize({ w: bmp.width, h: bmp.height });
      setFile(f);
    } catch (e) {
      console.error(e);
      alert("画像の読み込みに失敗しました。");
    }
  }

  // D&D
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f) loadFile(f);
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) loadFile(f);
  }

  // プレビュー描画
  useEffect(() => {
    const canvas = displayCanvasRef.current;
    const bmp = bitmap;
    const size = imageSize;
    if (!canvas || !bmp || !size) return;

    const container = containerRef.current;
    const dpr = window.devicePixelRatio || 1;

    // コンテナの表示領域にフィット
    const maxW = (container?.clientWidth || 800);
    const maxH = Math.max(240, Math.min(720, window.innerHeight * 0.6));

    const scale = Math.min(maxW / size.w, maxH / size.h);
    const dispW = Math.max(1, Math.floor(size.w * scale));
    const dispH = Math.max(1, Math.floor(size.h * scale));

    // canvasのCSSサイズと実ピクセルサイズ
    canvas.style.width = `${dispW}px`;
    canvas.style.height = `${dispH}px`;
    canvas.width = Math.max(1, Math.floor(dispW * dpr));
    canvas.height = Math.max(1, Math.floor(dispH * dpr));

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // pixelate: 小キャンバスへ縮小→最近傍拡大（imageSmoothing無効）
    const block = Math.max(1, Math.floor(pixelSize * scale * dpr));

    // 縮小先のサイズ（ブロック数）
    const smallW = Math.max(1, Math.floor(canvas.width / block));
    const smallH = Math.max(1, Math.floor(canvas.height / block));

    // オフスクリーンで縮小
    const off = document.createElement("canvas");
    off.width = smallW;
    off.height = smallH;
    const offCtx = off.getContext("2d");
    if (!offCtx) return;

    // ソースをプレビューサイズ相当にスケーリングしてから縮小
    // 先に大きめの中間キャンバスでソースをフィット
    const mid = document.createElement("canvas");
    mid.width = canvas.width;
    mid.height = canvas.height;
    const midCtx = mid.getContext("2d");
    if (!midCtx) return;
    midCtx.imageSmoothingEnabled = true;
    midCtx.drawImage(bmp, 0, 0, size.w, size.h, 0, 0, mid.width, mid.height);

    offCtx.imageSmoothingEnabled = true;
    offCtx.drawImage(mid, 0, 0, mid.width, mid.height, 0, 0, smallW, smallH);

    // 仕上げ: 最近傍で拡大→表示キャンバスへ
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(off, 0, 0, smallW, smallH, 0, 0, canvas.width, canvas.height);
  }, [bitmap, imageSize, pixelSize]);

  // フル解像度で処理 → PNGダウンロード
  async function handleDownload() {
    if (!bitmap || !imageSize) return;
    const { w, h } = imageSize;

    // キャンバス最大サイズの目安（環境差あり）。超える場合は自動縮小。
    const MAX = 16384; // 安全寄りの値
    const scaleDown = Math.min(1, MAX / Math.max(w, h));
    const outW = Math.max(1, Math.floor(w * scaleDown));
    const outH = Math.max(1, Math.floor(h * scaleDown));

    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext("2d");
    if (!ctx) return;

    // pixelate処理（フル解像度用）
    const block = Math.max(1, Math.floor(pixelSize * scaleDown));
    const smallW = Math.max(1, Math.floor(outW / block));
    const smallH = Math.max(1, Math.floor(outH / block));

    const mid = document.createElement("canvas");
    mid.width = outW;
    mid.height = outH;
    const midCtx = mid.getContext("2d");
    if (!midCtx) return;
    midCtx.imageSmoothingEnabled = true;
    midCtx.drawImage(bitmap, 0, 0, w, h, 0, 0, outW, outH);

    const small = document.createElement("canvas");
    small.width = smallW;
    small.height = smallH;
    const sctx = small.getContext("2d");
    if (!sctx) return;
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(mid, 0, 0, outW, outH, 0, 0, smallW, smallH);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, smallW, smallH, 0, 0, outW, outH);

    out.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      const ext = "png";
      const base = (file?.name?.replace(/\.[^.]+$/, "") || "pixelated");
      a.download = `${base}_mosaic_${pixelSize}px.${ext}`;
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
  }

  const hasImage = !!bitmap;

  return (
    <div className="min-h-screen w-full bg-gradient-to-br from-indigo-50 via-white to-pink-50 text-gray-800">
      <div className="mx-auto max-w-5xl px-4 py-8">
        <header className="flex items-center justify-between gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Pixelate Studio</h1>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={bgDots}
                onChange={(e) => setBgDots(e.target.checked)}
                className="h-4 w-4"
              />
              背景ドット
            </label>
          </div>
        </header>

        {/* Uploader */}
        <section className="mt-6">
          <div
            ref={containerRef}
            onDrop={onDrop}
            onDragOver={(e) => e.preventDefault()}
            className={[
              "relative rounded-2xl border-2 border-dashed p-6 transition",
              hasImage ? "border-transparent" : "border-indigo-200 hover:border-indigo-300",
              bgDots ? "bg-[radial-gradient(circle_at_1px_1px,_#e5e7eb_1px,_transparent_1px)] [background-size:20px_20px]" : "bg-white",
            ].join(" ")}
          >
            {!hasImage ? (
              <label className="flex cursor-pointer flex-col items-center justify-center gap-3 py-16 text-center">
                <div className="text-5xl">📸</div>
                <div className="text-base font-medium">画像をドラッグ＆ドロップ</div>
                <div className="text-sm text-gray-500">またはクリックして選択</div>
                <input type="file" accept="image/*" onChange={onPick} className="hidden" />
              </label>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-sm text-gray-600">
                    {file?.name}・{imageSize?.w}×{imageSize?.h}px
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="mr-1">粗さ:</span>
                    <label className="flex items-center gap-1">
                      <input
                        type="radio"
                        name="preset"
                        checked={!useCustom && preset === "small"}
                        onChange={() => {
                          setUseCustom(false);
                          setPreset("small");
                        }}
                      />
                      小
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="radio"
                        name="preset"
                        checked={!useCustom && preset === "medium"}
                        onChange={() => {
                          setUseCustom(false);
                          setPreset("medium");
                        }}
                      />
                      中
                    </label>
                    <label className="flex items-center gap-1">
                      <input
                        type="radio"
                        name="preset"
                        checked={!useCustom && preset === "large"}
                        onChange={() => {
                          setUseCustom(false);
                          setPreset("large");
                        }}
                      />
                      大
                    </label>
                    <label className="ml-3 flex items-center gap-2">
                      <input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} />
                      カスタム
                    </label>
                    <input
                      type="range"
                      min={2}
                      max={80}
                      value={customPixelSize}
                      onChange={(e) => setCustomPixelSize(parseInt(e.target.value))}
                      disabled={!useCustom}
                      className="w-40"
                    />
                    <span className="tabular-nums w-10 text-right">{pixelSize}</span>
                    <span className="text-gray-500">px/ブロック</span>
                  </div>
                </div>

                <div className="overflow-hidden rounded-2xl ring-1 ring-gray-200 bg-white/70 backdrop-blur">
                  <canvas ref={displayCanvasRef} className="block mx-auto" />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setFile(null);
                        setBitmap((b) => {
                          if (b) b.close();
                          return null;
                        });
                        setImageSize(null);
                      }}
                      className="rounded-xl border px-4 py-2 text-sm hover:bg-gray-50"
                    >
                      別の画像を選ぶ
                    </button>
                    <button
                      onClick={handleDownload}
                      className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-indigo-500 active:translate-y-[1px]"
                    >
                      PNGでダウンロード
                    </button>
                  </div>
                  <p className="text-xs text-gray-500">
                    超巨大画像はブラウザ制限により自動縮小されます。
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* How to */}
        <section className="mt-8 grid gap-4 sm:grid-cols-3">
          <StepCard title="1. 画像を入れる" desc="ドラッグ&ドロップ、またはクリックして画像を選択。EXIFの向きは自動反映。" />
          <StepCard title="2. 粗さを選ぶ" desc="小/中/大 またはカスタムスライダーでモザイクの粒度を調整。" />
          <StepCard title="3. ダウンロード" desc="プレビュー通りにPNGで保存。巨大画像は安全に縮小して出力。" />
        </section>

        <footer className="mt-10 text-center text-xs text-gray-500">
          © {new Date().getFullYear()} Pixelate Studio
        </footer>
      </div>
    </div>
  );
}

function StepCard({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm">
      <div className="text-sm font-semibold">{title}</div>
      <p className="mt-1 text-sm text-gray-600">{desc}</p>
    </div>
  );
}
