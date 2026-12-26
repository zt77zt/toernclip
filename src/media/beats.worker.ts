import { analyzeSamples } from './beats';

/** Rechnet neben der Oberfläche, damit die App beim Untersuchen eines Lieds bedienbar bleibt. */
self.onmessage = (e: MessageEvent<Float32Array>) => {
  self.postMessage(analyzeSamples(e.data));
};
