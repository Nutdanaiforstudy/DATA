document.addEventListener("DOMContentLoaded", () => {
  const algoButtons = document.querySelectorAll(".segmented-btn");
  const frameRange = document.getElementById("frameCountRange");
  const frameInput = document.getElementById("frameCountInput");
  const lossRange = document.getElementById("lossPercentRange");
  const lossInput = document.getElementById("lossPercentInput");
  const runBtn = document.getElementById("runBtn");
  const stepBtn = document.getElementById("stepBtn");
  const clearBtn = document.getElementById("clearBtn");
  const outputLog = document.getElementById("outputLog");
  const summaryText = document.getElementById("summaryText");
  const tabButtons = document.querySelectorAll(".tab");
  const codeBlocks = document.querySelectorAll(".code-block");
  const runModeLabel = document.getElementById("runModeLabel");
  const frameStatsLabel = document.getElementById("frameStatsLabel");
  const presets = document.querySelectorAll(".chip.preset");

  let currentAlgorithm = "gbn";
  let currentLines = [];
  let stepIndex = 0;

  const maxSeqNum = 63;
  const windowGBN = 63;
  const windowSEL = 32;
  const MAX_FRAMES = 21062;
  const ANIMATION_LIMIT = 2000; // Above this, use fast render

  algoButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      algoButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentAlgorithm = btn.dataset.value;
      updateSummary();
    });
  });

  presets.forEach((chip) => {
    chip.addEventListener("click", () => {
      const val = parseInt(chip.dataset.preset, 10);
      frameInput.value = val;
      frameRange.value = val;
      updateSummary();
    });
  });

  function linkRangeAndInput(rangeEl, inputEl, min, max) {
    const clamp = (v) => Math.min(max, Math.max(min, v || 0));

    rangeEl.addEventListener("input", () => {
      inputEl.value = rangeEl.value;
      updateSummary();
    });

    inputEl.addEventListener("input", () => {
      const val = clamp(parseInt(inputEl.value, 10));
      inputEl.value = val;
      rangeEl.value = val;
      updateSummary();
    });
  }

  linkRangeAndInput(frameRange, frameInput, 1, MAX_FRAMES);
  linkRangeAndInput(lossRange, lossInput, 0, 50);

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabButtons.forEach((b) => b.classList.remove("active"));
      codeBlocks.forEach((block) => block.classList.remove("active"));

      btn.classList.add("active");
      const targetId = btn.dataset.target;
      document.getElementById(targetId).classList.add("active");
    });
  });

  function sequenceFrameNum(frameIndex) {
    return frameIndex % (maxSeqNum + 1);
  }

  function getAckNumber(seqNum) {
    const mod = maxSeqNum + 1;
    return (seqNum + 1) % mod;
  }

  function randomLostFrames(totalFrames, percentage) {
    const lost = [];
    const percent = percentage / 100.0;
    const numLost = Math.ceil(totalFrames * percent);

    let i = 0;
    while (i < numLost) {
      const pick = Math.floor(Math.random() * totalFrames);
      let dup = false;
      for (let j = 0; j < lost.length; j++) {
        if (lost[j] === pick) {
          dup = true;
          break;
        }
      }
      if (dup) continue;
      lost.push(pick);
      i++;
    }

    lost.sort((a, b) => a - b);
    return lost;
  }

  function buildLine({ frameIndex, seq, ack, status }) {
    let badgeClass = "badge-ack";
    if (status === "Loss") badgeClass = "badge-loss";
    else if (status === "Retransmit") badgeClass = "badge-re";

    const line = document.createElement("div");
    line.className = "log-line";

    const frameLabel = document.createElement("span");
    frameLabel.innerHTML = `<strong>Frame ${frameIndex}</strong> (Seq ${seq})`;

    const statusSpan = document.createElement("span");
    statusSpan.className = `badge ${badgeClass}`;
    statusSpan.textContent =
      status === "Loss" ? "LOSS" : status === "Retransmit" ? "RE-TX" : "ACK";

    const ackSpan = document.createElement("span");
    ackSpan.textContent = ack || "";

    line.appendChild(frameLabel);
    line.appendChild(statusSpan);
    if (ack) {
      line.appendChild(ackSpan);
    }

    return line;
  }

  function runGoBackN(totalFrames, lostFrames) {
    const lines = [];
    const mod = maxSeqNum + 1;
    lines.push({
      header: true,
      text: `Go-Back-N ARQ (Window = ${windowGBN}, Seq 0..${maxSeqNum})`,
    });

    const retransmit = [];
    for (let i = 0; i < totalFrames; i++) {
      const seq = sequenceFrameNum(i);
      if (lostFrames.includes(i) && !retransmit.includes(i)) {
        lines.push({
          frameIndex: i,
          seq,
          ack: "-",
          status: "Loss",
        });

        const lastInOrderSeq = (seq - 1 + mod) % mod;
        const dupAckVal = getAckNumber(lastInOrderSeq);

        let j = i + 1;
        let dupCount = 0;
        while (dupCount < 3 && j < totalFrames) {
          const seqJ = sequenceFrameNum(j);
          lines.push({
            frameIndex: j,
            seq: seqJ,
            ack: `ACK ${dupAckVal}`,
            status: "Normal",
          });
          dupCount++;
          j++;
        }

        for (let k = i; k < j; k++) {
          const seqK = sequenceFrameNum(k);
          const ackVal = getAckNumber(seqK);
          lines.push({
            frameIndex: k,
            seq: seqK,
            ack: `ACK ${ackVal}`,
            status: "Retransmit",
          });
          if (!retransmit.includes(k)) {
            retransmit.push(k);
          }
        }

        i = j - 1;
      } else {
        const ackVal = getAckNumber(seq);
        lines.push({
          frameIndex: i,
          seq,
          ack: `ACK ${ackVal}`,
          status: "Normal",
        });
      }
    }

    return lines;
  }

  function runSelectiveRepeat(totalFrames, lostFrames) {
    const lines = [];
    lines.push({
      header: true,
      text: `Selective Repeat ARQ (Window = ${windowSEL}, Seq 0..${maxSeqNum})`,
    });

    const retransmit = [];
    for (let i = 0; i < totalFrames; i++) {
      const seq = sequenceFrameNum(i);
      if (lostFrames.includes(i) && !retransmit.includes(i)) {
        lines.push({
          frameIndex: i,
          seq,
          ack: "-",
          status: "Loss",
        });
        lines.push({
          frameIndex: i,
          seq,
          ack: `NACK ${seq}`,
          status: "Normal",
        });

        const ackVal = getAckNumber(seq);
        lines.push({
          frameIndex: i,
          seq,
          ack: `ACK ${ackVal}`,
          status: "Retransmit",
        });
        retransmit.push(i);
      } else {
        const ackVal = getAckNumber(seq);
        lines.push({
          frameIndex: i,
          seq,
          ack: `ACK ${ackVal}`,
          status: "Normal",
        });
      }
    }
    return lines;
  }

  function renderLines(lines, animated = false) {
    outputLog.innerHTML = "";
    if (!animated) {
      lines.forEach((entry) => {
        if (entry.header) {
          const h = document.createElement("div");
          h.className = "log-line";
          h.innerHTML = `<strong>${entry.text}</strong>`;
          outputLog.appendChild(h);
        } else {
          outputLog.appendChild(buildLine(entry));
        }
      });
      outputLog.scrollTop = outputLog.scrollHeight;
      return;
    }

    let idx = 0;
    function stepRender() {
      if (idx >= lines.length) return;
      const entry = lines[idx];
      if (entry.header) {
        const h = document.createElement("div");
        h.className = "log-line";
        h.innerHTML = `<strong>${entry.text}</strong>`;
        outputLog.appendChild(h);
      } else {
        outputLog.appendChild(buildLine(entry));
      }
      outputLog.scrollTop = outputLog.scrollHeight;
      idx++;
      if (idx < lines.length) {
        setTimeout(stepRender, 70);
      }
    }

    stepRender();
  }

  function updateSummary(extra) {
    const frames = parseInt(frameInput.value, 10) || 1;
    const loss = parseInt(lossInput.value, 10) || 0;
    const algoLabel = currentAlgorithm === "gbn" ? "Go-Back-N" : "Selective Repeat";
    const window = currentAlgorithm === "gbn" ? windowGBN : windowSEL;

    let text = `Using <strong>${algoLabel}</strong> with a sliding window of <strong>${window}</strong> and <strong>${frames.toLocaleString()}</strong> frames. `;
    text += `Randomly losing about <strong>${loss}%</strong> of the frames to trigger retransmissions.`;

    if (extra) {
      text += "<br><br>" + extra;
    }

    summaryText.innerHTML = text;
  }

  function updateRunModeLabel(linesCount, frames, lostCount) {
    const animated = linesCount <= ANIMATION_LIMIT;
    runModeLabel.textContent = animated
      ? "Mode: animated (smoother timeline)"
      : "Mode: fast render (optimized for large runs)";

    frameStatsLabel.textContent = `Frames: ${frames.toLocaleString()} · Approx. events: ${linesCount.toLocaleString()} · Lost frames: ${lostCount.toLocaleString()}`;
  }

  runBtn.addEventListener("click", () => {
    const totalFramesRaw = parseInt(frameInput.value, 10) || 1;
    const lossPercentRaw = parseInt(lossInput.value, 10) || 0;

    const boundedFrames = Math.max(1, Math.min(MAX_FRAMES, totalFramesRaw));
    const boundedLoss = Math.max(0, Math.min(50, lossPercentRaw));

    frameInput.value = boundedFrames;
    frameRange.value = boundedFrames;
    lossInput.value = boundedLoss;
    lossRange.value = boundedLoss;

    const lostFrames = randomLostFrames(boundedFrames, boundedLoss);

    let headerInfo = `Total frames: ${boundedFrames.toLocaleString()}  |  Lost frames: [${lostFrames.join(
      ", "
    )}]`;
    if (lostFrames.length === 0) {
      headerInfo = `Total frames: ${boundedFrames.toLocaleString()}  |  No lost frames for this run`;
    }

    let lines;
    if (currentAlgorithm === "gbn") {
      lines = runGoBackN(boundedFrames, lostFrames);
    } else {
      lines = runSelectiveRepeat(boundedFrames, lostFrames);
    }
    lines.unshift({ header: true, text: headerInfo });

    currentLines = lines;
    stepIndex = 0;
    stepBtn.disabled = false;

    const animated = lines.length <= ANIMATION_LIMIT;
    updateRunModeLabel(lines.length, boundedFrames, lostFrames.length);

    outputLog.innerHTML = "";
    renderLines(lines, animated);
    updateSummary(
      animated
        ? "Timeline is animated so you can follow each event step by step."
        : "Timeline is rendered in fast mode to handle the large number of events efficiently."
    );
  });

  clearBtn.addEventListener("click", () => {
    outputLog.innerHTML = "";
    currentLines = [];
    stepIndex = 0;
    stepBtn.disabled = true;
    runModeLabel.textContent = "Mode: animated";
    frameStatsLabel.textContent = "";
    updateSummary();
  });

  stepBtn.addEventListener("click", () => {
    if (!currentLines.length) return;

    if (currentLines.length > ANIMATION_LIMIT) {
      // For very large runs, step mode would be too slow; fall back to fast render.
      renderLines(currentLines, false);
      stepBtn.disabled = true;
      return;
    }

    if (stepIndex === 0) {
      outputLog.innerHTML = "";
    }
    if (stepIndex < currentLines.length) {
      const entry = currentLines[stepIndex];
      if (entry.header) {
        const h = document.createElement("div");
        h.className = "log-line";
        h.innerHTML = `<strong>${entry.text}</strong>`;
        outputLog.appendChild(h);
      } else {
        outputLog.appendChild(buildLine(entry));
      }
      outputLog.scrollTop = outputLog.scrollHeight;
      stepIndex++;
    }
    if (stepIndex >= currentLines.length) {
      stepBtn.disabled = true;
    }
  });

  updateSummary();
});
