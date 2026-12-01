(function () {
  "use strict";

  // Native groups in data-construction-animated.svg carry data-flow-step.
  // Steps accumulate in order; connectors appear with their destination.
  // The training-data backdrop and overall title appear after both pairs.
  window.DUOEDIT_FLOWS = window.DUOEDIT_FLOWS || {};
  window.DUOEDIT_FLOWS.data = {
    width: 1800,
    height: 662,
    viewBox: "0 0 1800 662",
    stages: [
      {
        title: "Start with removal pairs",
        description: "An object-present source video, its object-absent target, and a removal mask provide paired supervision for the removal primitive."
      },
      {
        title: "Track subjects",
        description: "SAM 3.1 uses the source video and removal mask to segment and track the target subjects across frames."
      },
      {
        title: "Retain subject identities",
        description: "Tracked masks retain distinct subject IDs over time. These identities connect each subject's spatial guidance to its appearance reference."
      },
      {
        title: "Build box trajectories",
        description: "Bounding boxes extracted from the subject tracks provide spatial trajectories, with each box sequence retaining its subject ID."
      },
      {
        title: "Extract masked crops",
        description: "The tracked masks isolate each subject's appearance from the source video, producing appearance crops matched to the subject IDs."
      },
      {
        title: "Augment appearance",
        description: "HunyuanImage-3.0-Instruct-Distil augments the masked crops by changing viewpoint and lighting and completing occluded regions."
      },
      {
        title: "Collect unaligned references",
        description: "The augmented images provide appearance references without requiring alignment to the target video. Each reference retains the same subject ID as its box trajectory."
      },
      {
        title: "Assemble insertion pairs",
        description: "Swapping the original source and target gives the insertion direction. The reversed video pair, box trajectories, and ID-matched references together provide insertion supervision."
      },
      {
        title: "DuoEdit training data",
        description: "The completed removal and insertion pairs form the training data for DuoEdit's two primitive operators."
      }
    ]
  };
})();
