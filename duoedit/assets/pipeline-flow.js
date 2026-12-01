(function () {
  "use strict";

  // Native groups in method-animated.svg carry data-flow-step="0" through
  // "10". Stages accumulate into the complete, unchanged diagram; incoming
  // connections appear with their destination module. The legend stays visible.

  window.DUOEDIT_FLOWS = window.DUOEDIT_FLOWS || {};
  window.DUOEDIT_FLOWS.pipeline = {
    width: 1800,
    height: 783,
    viewBox: "0 662 1800 783",
    stages: [
      {
        title: "Source and target videos",
        description: "Paired source and target videos define the removal or insertion task. The same pair is used in opposite directions for the two primitives.",
      },
      {
        title: "Removal mask",
        description: "The removal mask marks the region to erase for removal examples. Insertion examples use an empty removal mask.",
      },
      {
        title: "References, IDs, and box tracks",
        description: "Insertion examples combine unaligned appearance references, subject IDs, and box tracks with matching IDs. These conditions are empty for removal examples.",
      },
      {
        title: "Shared VAE encoding",
        description: "A frozen VAE encodes the references, IDs, source video, and box tracks. The binary removal mask bypasses the VAE and is processed separately before joining the video conditions.",
      },
      {
        title: "Reference projection",
        description: "Reference appearance and subject-ID latents are concatenated along the channel dimension. A trainable reference projection converts them into reference tokens."
      },
      {
        title: "Video projection",
        description: "The source, box tracks, processed removal mask, and noisy target are concatenated before the video input projection. Target-input weights remain frozen, while condition-input weights and the projection bias are trained."
      },
      {
        title: "Joint token sequence",
        description: "Projected reference tokens are prepended to the video tokens. Their shared subject IDs associate appearance references with the corresponding box tracks."
      },
      {
        title: "Shared DiT and flow matching",
        description: "The shared DiT processes reference and video tokens with separate text conditioning. Flow matching trains LoRA and the input adapters on removal or insertion pairs, while the pretrained DiT backbone remains frozen."
      },
      {
        title: "Inference source",
        description: "At inference, the same model receives a source video with several requested edit locations. The illustrated scene contains regions for insertion, replacement, and removal."
      },
      {
        title: "Compositional controls",
        description: "Appearance references and spatial controls specify a potted-plant insertion, replacement of the metal tray with a red baking dish, and removal of the silver knife."
      },
      {
        title: "Joint edited output",
        description: "DuoEdit produces all three edits together in one inference run. This composition is achieved without training on mixed edit compositions."
      }
    ]
  };
})();
