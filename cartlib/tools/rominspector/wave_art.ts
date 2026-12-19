
/**
 * Generates a braille-based ASCII art representation of a PCM audio waveform.
 * Each braille character represents a 2x4 pixel block, allowing for high-density rendering.
 * The function supports multi-channel audio and auto-zoom for better visualization.
 *
 * @param pcm - The PCM audio data as a Uint8Array.
 * @param bits - The bit depth of the audio (8, 16, 24, or 32 bits).
 * @param cols - The number of columns in the output ASCII art.
 * @param baseRows - The base number of rows in the output (default: 80).
 * @param channels - The number of audio channels (default: 1).
 * @param autoZoomFloor - The auto-zoom floor as a fraction of the maximum amplitude (default: 0.25).
 * @returns A string containing the braille-based ASCII art representation of the waveform.
 */
export function asciiWaveBraille(
	pcm: Uint8Array,
	bits: 8 | 16 | 24 | 32,
	cols: number,
	baseRows = 80,
	channels = 1,
	autoZoomFloor = .25           // 0-1   (0.25 ≅ –12 dBFS)
): string {

	const BRAILLE = 0x2800;
	const DOT = [[0, 1, 2, 6], [3, 4, 5, 7]];         // (dx,dy)→bit
	const cellCols = Math.max(1, Math.floor(cols) - 1);

	/* ---------- sample → float helper ---------- */
	const BPS = bits >> 3;
	const toF = (i: number): number => {
		if (bits === 8) return (pcm[i] - 128) / 128;
		if (bits === 16) return ((pcm[i] | pcm[i + 1] << 8) << 16 >> 16) / 32768;
		if (bits === 24) return ((pcm[i] | pcm[i + 1] << 8 | pcm[i + 2] << 16) << 8 >> 8) / 8388608;
		return (pcm[i] | pcm[i + 1] << 8 | pcm[i + 2] << 16 | pcm[i + 3] << 24) / 2147483648;
	};

	/* ---------- 1. peaks + RMS over gelijk verdeelde tijdvakken ---------- */
	const S = Math.floor(pcm.length / BPS / channels); // total #samples (integer)
	if (S <= 0) return '';
	const numSubCols = cellCols * 2;
	const step = S / numSubCols;

	// Compute DC offset (mean) and subtract it to remove baseline wander.
	let sumAll = 0;
	for (let s = 0; s < S; ++s) {
		let v = 0;
		for (let ch = 0; ch < channels; ++ch) v += toF((s * channels + ch) * BPS);
		sumAll += v / channels;
	}
	const dcMean = S > 0 ? sumAll / S : 0;

	type PeakInfo = { mn: number; mx: number; rms: number };
	const peaks: PeakInfo[] = [];

	for (let c = 0; c < numSubCols; ++c) {
		const s0 = Math.floor(c * step);
		let s1 = Math.min(S, Math.floor((c + 1) * step));
		if (s1 <= s0) {
			if (s0 >= S) {
				peaks.push({ mn: 0, mx: 0, rms: 0 });
				continue;
			}
			s1 = Math.min(S, s0 + 1);
		}

		let mn = 1, mx = -1;
		let sumSq = 0;
		let cnt = 0;
		for (let s = s0; s < s1; ++s) {
			let v = 0;
			for (let ch = 0; ch < channels; ++ch) v += toF((s * channels + ch) * BPS);
			v = v / channels - dcMean;
			if (v < mn) mn = v;
			if (v > mx) mx = v;
			sumSq += v * v;
			++cnt;
		}
		const rms = cnt > 0 ? Math.sqrt(sumSq / cnt) : 0;
		peaks.push({ mn, mx, rms });
	}

	/* ---------- 2. globale max + auto-zoom (use peaks + rms) ---------- */
	let gMax = 0;
	for (const p of peaks) gMax = Math.max(gMax, Math.abs(p.mn), Math.abs(p.mx), p.rms);

	// Smooth the RMS envelope a little to reduce visual jitter.
	const nPeaks = peaks.length;
	const rms = new Float32Array(nPeaks);
	for (let i = 0; i < nPeaks; ++i) rms[i] = peaks[i].rms;
	const rmsSmoothed = new Float32Array(nPeaks);
	for (let i = 0; i < nPeaks; ++i) {
		const a = rms[i];
		const b = i > 0 ? rms[i - 1] : a;
		const c = i + 1 < nPeaks ? rms[i + 1] : a;
		rmsSmoothed[i] = (a + b + c) / 3;
	}

	// Auto-zoom factor: if the global max is below the auto-zoom floor,
	// scale the effective amplitude so small signals remain visible.
	const gain = gMax > 0 && gMax < autoZoomFloor ? autoZoomFloor / gMax : 1;
	const rows = Math.max(1, Math.floor(baseRows));
	const effectiveMax = Math.max(gMax * gain, 1e-9);
	const scale = ((rows * 4 - 1) / 2) / effectiveMax;

	/* ---------- 3. braille-grid ---------- */
	const grid: number[][] = Array.from({ length: rows }, () => Array(cellCols).fill(0));
	const cellPeaks: Array<[number, number]> = Array.from({ length: cellCols }, () => [1, -1] as [number, number]);
	const cellRms: Float32Array = new Float32Array(cellCols);

	for (let x = 0; x < cellCols * 2; ++x) {
		const p = peaks[x] || { mn: 0, mx: 0, rms: 0 };
		const mn = p.mn, mx = p.mx;
		const cellX = x >> 1;
		if (mn < cellPeaks[cellX][0]) cellPeaks[cellX][0] = mn;
		if (mx > cellPeaks[cellX][1]) cellPeaks[cellX][1] = mx;
		const yMin = Math.round(rows * 4 / 2 - mx * scale);
		const yMax = Math.round(rows * 4 / 2 - mn * scale);

		for (let y = Math.max(0, yMin); y <= Math.min(rows * 4 - 1, yMax); ++y) {
			const cellY = y >> 2;
			const subY = y & 3;
			const subX = x & 1;
			grid[cellY][cellX] |= 1 << DOT[subX][subY];
		}

	}

	// build per-cell RMS by averaging the two sub-columns
	for (let cx = 0; cx < cellCols; ++cx) {
		const i0 = cx * 2;
		const i1 = Math.min(nPeaks - 1, i0 + 1);
		cellRms[cx] = (rmsSmoothed[i0] + rmsSmoothed[i1]) * 0.5;
	}


	/* ---------- 4. naar string ---------- */
	const art = grid
		.map((row, _rowIdx) => row
			.map((code, colIdx) => {
				if (!code) return ' ';
				// Use smoothed RMS amplitude together with sign-aware peaks to
				// choose a more informative color/intensity.
				const [mn, mx] = cellPeaks[colIdx];
				const rmsVal = cellRms[colIdx] / (gMax || 1);
				let colorTag = '';
				if (rmsVal > 0.55 || mn < -0.35 || mx > 0.35) colorTag = '{light-red-fg}';
				else if (rmsVal > 0.25 || mn < -0.15 || mx > 0.15) colorTag = '{light-yellow-fg}';
				else colorTag = '{light-blue-fg}';
				return colorTag + String.fromCharCode(BRAILLE + code) + '{/}';
			})
			.join(''))
		.join('\n');
	// Remove trailing empty lines
	// disable-next-line newline_normalization_pattern -- generated ASCII art trims only terminal blank LF rows.
	return art.replace(/(?:[^\S\r\n]*\n)+$/, '').trimEnd();
}
