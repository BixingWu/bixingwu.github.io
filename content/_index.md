---
title: Bixing Wu
description: Academic homepage of Bixing Wu, an undergraduate student at Zhejiang University working on computer vision, with a focus on visual representation learning, video understanding, and active perception.
params:
  profile:
    affiliation: Zhejiang University
    role: Undergraduate Student
    email: bixing.wu.cs@gmail.com
    scholar: "https://scholar.google.com/citations?user=Hl4P2kYAAAAJ&hl=en"
    github: https://github.com/BixingWu
    portrait: assets/portrait.jpg
    portrait_alt: "My illustrated avatar: a figure facing the sea beneath an orange and blue sunset."
    # cv: assets/cv.pdf        # adds a CV link after GitHub
  # cover: plain               # the quiet cover: the portrait on the page itself, without the blue wall
  contribution_note: "* Equal contribution"
  publications:
    - short_name: Ocula
      title: "Ocula: Active Sparse Perception Makes Better Visual Encoders"
      venue: arXiv 2026
      authors:
        - Bixing Wu*
        - Chenghan Yang*
        - Lihe Yang
        - Yujia Zhang
        - Xiaoyang Wu
        - Hengshuang Zhao
      figure: assets/ocula.webp
      figure_width: 1461
      figure_height: 777
      figure_label: overview
      figure_source: "/paper/ocula/#S0.F1"
      figure_alt: Ocula's gaze over a show-jumping video. Starting at the center, it follows the rider across three frames and predicts where to look next, sampling densely around each fixation and sparsely elsewhere.
      summary: Ocula is a visual encoder that uses its own sparse observations to choose where to look next, keeping fine detail near a learned gaze and coarse coverage of the whole frame under a fixed patch budget.
      project: https://ocula-asp.github.io/
      url: https://arxiv.org/abs/2612.02359
      pdf: https://arxiv.org/pdf/2612.02359
      code: https://github.com/hku-sail/Ocula
      bibtex: assets/ocula.bib
    - short_name: AHA
      title: Asymmetric Hierarchical Anchoring for Robust Audio-Visual Cross-Modal Generalization
      venue: NeurIPS 2026
      authors:
        - Bixing Wu*
        - Yuhong Zhao*
        - Zongli Ye*
        - Jiachen Lian
        - Xiangyu Yue
        - Gopala Anumanchipalli
      figure: assets/aha.png
      figure_width: 1994
      figure_height: 928
      figure_source: "/paper/aha/#S3.F2"
      figure_alt: AHA architecture showing audio and video encoders, the shared semantic anchor, local sliding alignment, and the gradient-reversal adversarial decoupler.
      url: https://arxiv.org/abs/2602.03570
      pdf: https://arxiv.org/pdf/2602.03570
      bibtex: assets/aha.bib
    - short_name: HuPER
      title: "HuPER: A Human-Inspired Framework for Phonetic Perception"
      venue: NeurIPS 2026
      authors:
        - Chenxu Guo*
        - Jiachen Lian*
        - Yisi Liu
        - Baihe Huang
        - Shriyaa Narayanan
        - Bixing Wu
        - Zoe Ezzes
        - Jet Vonk
        - Zachary Miller
        - Cheol Jun Cho
        - Maria Gorno-Tempini
        - Gopala Anumanchipalli
      figure: assets/huper.png
      figure_width: 2000
      figure_height: 762
      figure_source: "/paper/huper/#S1.F2"
      figure_alt: HuPER's speech encoder and decoder feed a scheduler that selects a route for prompted reading, spontaneous speech, or less intelligible speech.
      url: https://arxiv.org/abs/2602.01634
      pdf: https://arxiv.org/pdf/2602.01634
      code: https://github.com/Berkeley-Speech-Group/HuPER
      bibtex: assets/huper.bib
  experience:
    - institution: Zhejiang University
      logo: assets/zju-mark.png
      monochrome: true
      homepage: https://www.zju.edu.cn/english/
      dates: Sep 2023 – present
      role: B.Eng. student in Microelectronic Science and Engineering
      detail: Advanced Class of Engineering Education, Chu Kochen Honors College
    - institution: The University of Hong Kong
      logo: assets/hku-mark.svg
      homepage: https://www.hku.hk/
      dates: Jul – Aug 2026
      role: Student Research Assistant, School of Computing and Data Science
      detail: Advisor · Prof. Hengshuang Zhao
    - institution: University of California, Berkeley
      logo: assets/berkeley-mark.svg
      homepage: https://www.berkeley.edu/
      dates: Aug 2025 – May 2026
      role: Research Intern, Berkeley Speech Group
      detail: Advisor · Prof. Gopala Anumanchipalli
---

I work on computer vision, focusing on visual representation learning and video understanding. Currently, I am exploring active perception&#8288;—how models selectively observe dynamic scenes under sparse budgets.
