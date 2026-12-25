class VoiceGate extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "threshold", defaultValue: 0.00316227766, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "gain", defaultValue: 1, minValue: 0, maxValue: 1, automationRate: "k-rate" },
    ];
  }

  openUntil = 0;
  previousThreshold = 0;
  speaking = false;

  process([input], [output], parameters) {
    const source = input[0];
    const target = output[0];
    const threshold = parameters.threshold[0];
    if (threshold !== this.previousThreshold) this.openUntil = 0;
    this.previousThreshold = threshold;
    let power = 0;
    if (source) for (const sample of source) power += sample * sample;
    // Keep the end of a word through brief gaps in speech.
    if (source && power / source.length >= threshold * threshold) this.openUntil = currentFrame + sampleRate * 0.18;
    const gain = parameters.gain[0];
    const speaking = Boolean(source) && gain > 0 && currentFrame < this.openUntil;
    if (speaking !== this.speaking) {
      this.speaking = speaking;
      this.port.postMessage(speaking);
    }
    if (source && speaking) {
      for (let i = 0; i < target.length; i++) target[i] = source[i] * gain;
    }
    return true;
  }
}

registerProcessor("perfectly-voice-gate", VoiceGate);
