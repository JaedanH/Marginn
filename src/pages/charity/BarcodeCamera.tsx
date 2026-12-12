import { useEffect, useRef, useState } from 'react';

interface DetectedBarcode {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]>;
}

type BarcodeDetectorCtor = {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
};

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new DOMException('Camera timed out', 'AbortError')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function detectorCtor(): BarcodeDetectorCtor | null {
  const candidate = (window as Window & { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return typeof candidate === 'function' ? candidate : null;
}

/**
 * Live scanner. Uses the browser BarcodeDetector when it exists, otherwise
 * ZXing (@zxing/browser MIT, @zxing/library Apache-2.0). No AGPL decoder.
 */
export default function BarcodeCamera({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const [state, setState] = useState<'starting' | 'scanning' | 'denied' | 'unsupported' | 'manual'>('starting');
  const [detail, setDetail] = useState('Starting the camera…');

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let controls: { stop: () => void } | null = null;

    const stopTracks = () => {
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
    };

    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState('unsupported');
        setDetail('This browser has no camera. Type the ISBN or barcode below.');
        return;
      }
      try {
        stream = await withTimeout(navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' } },
        }), 3500);
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setState('denied');
          setDetail('Camera permission was blocked. Type the ISBN or barcode below.');
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setState('unsupported');
          setDetail('No camera was found on this device. Type the ISBN or barcode below.');
        } else {
          setState('manual');
          setDetail('The camera could not start. Type the ISBN or barcode below.');
        }
        return;
      }
      if (cancelled) {
        stopTracks();
        return;
      }
      const video = videoRef.current;
      if (!video) {
        stopTracks();
        setState('manual');
        setDetail('The camera preview could not open. Type the ISBN or barcode below.');
        return;
      }
      video.srcObject = stream;
      await withTimeout(video.play(), 2000).catch(() => undefined);
      if (cancelled) {
        stopTracks();
        return;
      }

      const Detector = detectorCtor();
      if (Detector) {
        setState('scanning');
        setDetail('Point the camera at the barcode. ISBN-13, EAN-13 and UPC-A.');
        let formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
        try {
          const supported = Detector.getSupportedFormats ? await Detector.getSupportedFormats() : [];
          if (supported.length > 0) formats = formats.filter((format) => supported.includes(format));
        } catch {
          formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
        }
        const detector = new Detector({ formats });
        const tick = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const raw = codes.find((code) => code.rawValue)?.rawValue;
            if (raw) {
              onCodeRef.current(raw);
              return;
            }
          } catch {
            // Keep the preview up. The next frame may decode.
          }
          raf = requestAnimationFrame(() => {
            void tick();
          });
        };
        void tick();
        return;
      }

      try {
        const [{ BrowserMultiFormatReader }, library] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ]);
        if (cancelled) return;
        const hints = new Map();
        hints.set(library.DecodeHintType.POSSIBLE_FORMATS, [
          library.BarcodeFormat.EAN_13,
          library.BarcodeFormat.EAN_8,
          library.BarcodeFormat.UPC_A,
          library.BarcodeFormat.UPC_E,
        ]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 250 });
        let hit = false;
        controls = await reader.decodeFromStream(stream, video, (result) => {
          if (cancelled || hit || !result) return;
          const text = result.getText();
          if (!text) return;
          hit = true;
          controls?.stop();
          onCodeRef.current(text);
        });
        if (cancelled) {
          controls.stop();
          return;
        }
        setState('scanning');
        setDetail('Point the camera at the barcode. ISBN-13, EAN-13 and UPC-A.');
      } catch {
        stopTracks();
        if (!cancelled) {
          setState('manual');
          setDetail('Live scanning is not available in this browser. Type the ISBN or barcode below.');
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      controls?.stop();
      stopTracks();
    };
  }, []);

  return (
    <div>
      <div className="overflow-hidden rounded-3xl bg-[#122b1e]">
        <video
          ref={videoRef}
          className={state === 'scanning' ? 'aspect-[4/3] w-full object-cover' : 'hidden'}
          muted
          playsInline
          autoPlay
        />
        {state !== 'scanning' && (
          <p className="px-4 py-8 text-sm text-white">{detail}</p>
        )}
      </div>
      {state === 'scanning' && <p className="mt-2 text-xs text-stone-500">{detail}</p>}
    </div>
  );
}
