// Pure numeric helpers for the duration prediction feature (see
// PredictionService). No dependencies, handwritten instead of pulling in
// a linear algebra lib, because the matrices here are always small
// (number of features + bias, at most 5-6).

export interface Scaler {
  mean: number;
  std: number;
}

// Z-score standardization: (x - mean) / std, with protection against a
// zero variance column (e.g. all training tasks happening to have
// exactly the same difficulty) which would cause a division by zero.
export function fitScaler(values: number[]): Scaler {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  return { mean, std: std > 1e-8 ? std : 1 };
}

export function applyScaler(value: number, scaler: Scaler): number {
  return (value - scaler.mean) / scaler.std;
}

export function invertScaler(scaledValue: number, scaler: Scaler): number {
  return scaledValue * scaler.std + scaler.mean;
}

// Ordinary Least Squares via the normal equations: beta = (X^T X)^-1 X^T y.
// X already includes the bias column (a 1 at the start of each row)
// when it arrives here. Solved by Gauss-Jordan elimination on the
// augmented matrix [X^T X | X^T y], suitable for the always small number of
// features of this feature, it would NOT be the right choice for anything of
// higher dimension.
//
// RIDGE_LAMBDA (Ridge regularization, applied to the diagonal, excluding the
// bias): with as few training rows as the minimum of 10 and 5
// columns (bias + 4 features), X^T X can become nearly singular if two
// features happen to be correlated in the data of this specific user
// (e.g. all HARD tasks also having high weightPercentage). Without
// this, Gauss-Jordan elimination would blow up or return
// absurd coefficients on a nearly singular matrix, instead of just an
// imprecise prediction.
const RIDGE_LAMBDA = 0.5;

export function solveOls(X: number[][], y: number[]): number[] {
  const numFeatures = X[0].length;

  const XtX: number[][] = Array.from({ length: numFeatures }, () =>
    new Array<number>(numFeatures).fill(0),
  );
  const Xty: number[] = new Array<number>(numFeatures).fill(0);

  for (const row of X) {
    for (let i = 0; i < numFeatures; i++) {
      for (let j = 0; j < numFeatures; j++) {
        XtX[i][j] += row[i] * row[j];
      }
    }
  }
  for (let rowIdx = 0; rowIdx < X.length; rowIdx++) {
    for (let i = 0; i < numFeatures; i++) {
      Xty[i] += X[rowIdx][i] * y[rowIdx];
    }
  }

  for (let i = 1; i < numFeatures; i++) {
    XtX[i][i] += RIDGE_LAMBDA;
  }

  return gaussJordanSolve(XtX, Xty);
}

// Solves A * beta = b for beta, by Gauss-Jordan elimination with
// partial pivoting. The input matrix is never mutated: work is always
// done on a local augmented copy [A | b].
function gaussJordanSolve(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivotRow][col])) {
        pivotRow = row;
      }
    }
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-10) {
      // Singular even after Ridge regularization. Extremely
      // unlikely given RIDGE_LAMBDA above, but fails safely instead
      // of dividing by near zero and returning garbage coefficients.
      throw new Error('Matrix is singular, cannot solve for OLS coefficients.');
    }

    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}
