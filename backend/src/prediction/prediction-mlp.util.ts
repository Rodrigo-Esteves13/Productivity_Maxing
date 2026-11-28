// Small MLP for the duration prediction feature, used only when the
// user already has enough training data (see PREDICTION_THRESHOLDS in
// prediction.service.ts).
//
// @tensorflow/tfjs (pure JS/WASM version, not tfjs-node), switched from
// tfjs-node after it introduced a critical vulnerability in
// `npm audit` (arbitrary file write via tar/@mapbox/node-pre-gyp, the
// mechanism tfjs-node uses to fetch the precompiled native
// binary, see PREDICTION_SETUP.md for the history). Without
// native bindings, this package has neither that dependency chain
// nor that build risk.
//
// The import remains dynamic (never at the top of the file) even without the
// native bindings risk: an isolated failure here (e.g. a version
// bug) only breaks this specific call, PredictionService catches
// the error and falls back to linear regression instead of dragging down the rest of
// the backend.

type TFModule = typeof import('@tensorflow/tfjs');

export interface TrainedMlp {
  predict: (features: number[]) => number;
}

const EPOCHS = 200;
const LEARNING_RATE = 0.05;

export async function trainMlp(
  X: number[][],
  y: number[],
): Promise<TrainedMlp> {
  const tf: TFModule = await import('@tensorflow/tfjs');
  // Without this, tfjs may try to start with the WebGL backend (the
  // browser default) which does not exist in Node. tf.ready() ensures it
  // stays on the pure CPU backend, which is what this package ships by default
  // outside the browser.
  await tf.ready();

  const numFeatures = X[0].length;
  const xTensor = tf.tensor2d(X);
  const yTensor = tf.tensor2d(y.map((v) => [v]));

  // Tiny network on purpose: with tens (not thousands) of samples
  // from a single user, a large network would only memorize the noise instead of
  // learning a generalizable pattern. 4 features -> 8 -> 4 -> 1 is already
  // more capacity than the data can justify, but gives some
  // margin for non-linear relations that linear regression (used
  // below MIN_SAMPLES_FOR_MLP samples) does not capture.
  const model = tf.sequential();
  model.add(
    tf.layers.dense({
      units: 8,
      activation: 'relu',
      inputShape: [numFeatures],
    }),
  );
  model.add(tf.layers.dense({ units: 4, activation: 'relu' }));
  model.add(tf.layers.dense({ units: 1, activation: 'linear' }));
  model.compile({
    optimizer: tf.train.adam(LEARNING_RATE),
    loss: 'meanSquaredError',
  });

  await model.fit(xTensor, yTensor, {
    epochs: EPOCHS,
    verbose: 0,
    shuffle: true,
  });

  xTensor.dispose();
  yTensor.dispose();

  return {
    predict: (features: number[]) => {
      const input = tf.tensor2d([features]);
      const output = model.predict(input) as ReturnType<TFModule['tensor2d']>;
      const [value] = output.dataSync();
      input.dispose();
      output.dispose();
      return value;
    },
  };
}
