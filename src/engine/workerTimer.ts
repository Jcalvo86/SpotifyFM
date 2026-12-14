/**
 * Crea un intervalo basado en un Web Worker inline para evitar que Chrome/Edge
 * suspendan o ralenticen el polling cuando la pestaña está en segundo plano.
 */
export function createBackgroundInterval(callback: () => void, intervalMs: number): () => void {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    const id = window.setInterval(callback, intervalMs);
    return () => window.clearInterval(id);
  }

  try {
    const workerCode = `
      let timerId = null;
      self.onmessage = function(e) {
        if (e.data && e.data.type === 'start') {
          if (timerId !== null) clearInterval(timerId);
          timerId = setInterval(function() { self.postMessage('tick'); }, e.data.interval);
        } else if (e.data && e.data.type === 'stop') {
          if (timerId !== null) clearInterval(timerId);
          timerId = null;
        }
      };
    `;
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const worker = new Worker(url);

    worker.onmessage = () => {
      callback();
    };
    worker.postMessage({ type: 'start', interval: intervalMs });

    return () => {
      worker.postMessage({ type: 'stop' });
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = window.setInterval(callback, intervalMs);
    return () => window.clearInterval(id);
  }
}
