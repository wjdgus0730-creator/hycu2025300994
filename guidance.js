/*
 * Frequency-specific inspection and mitigation guidance for octave-band reports.
 * Rules are an educational checklist, not a diagnosis or an attenuation model.
 * Source guidance is paraphrased; no dB reduction or legal compliance is predicted.
 */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NoiseGuidance = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SOURCES = [
    {
      id: "niosh-engineering",
      title: "NIOSH — Implement Engineering Controls",
      url: "https://www.cdc.gov/niosh/noise/prevent/engineering.html",
      supports: "유지보수·진동 전달 차단·흡음·차음 구조의 역할과 저주파 차단의 한계"
    },
    {
      id: "hse-reduce",
      title: "HSE — How do I reduce noise?",
      url: "https://www.hse.gov.uk/noise/reducenoise.htm",
      supports: "발생원 유지보수, 진동 패널의 제진, 전달 경로와 작업 위치 개선"
    },
    {
      id: "osha-noise",
      title: "OSHA Technical Manual — Noise",
      url: "https://www.osha.gov/otm/section-3-health-hazards/chapter-5",
      supports: "주파수 분석·발생원 분리 확인, 소음기·방진·차음·흡음의 적용 검토"
    }
  ];

  const COMMON_VERIFICATION = [
    "개선 전후에 같은 측정 위치·거리·높이·기기 부하·가동 상태·측정 시간을 유지하고, 배경 소음과 주변 반사면 변화도 기록합니다.",
    "계측기의 교정 상태와 같은 주파수 가중치·시간 가중치·밴드 폭을 확인한 뒤, 선택한 밴드의 Leq와 전체 Leq를 각각 비교합니다.",
    "한 가지 조치씩 적용해 반복 측정합니다. 선택 밴드가 줄어도 다른 밴드가 증가하거나 운전 성능이 나빠지지 않았는지 확인합니다."
  ];

  const COMMON_LIMITS = [
    "주파수 하나로 발생원을 확정할 수 없습니다. 아래 원인과 대책은 현장에서 확인할 후보입니다.",
    "제공된 샘플 RND는 1옥타브 통계이며 FFT나 1/3옥타브 자료가 아닙니다. 선택한 중심주파수는 한 개의 정확한 순음이 아니라 해당 밴드를 대표합니다.",
    "제공된 샘플 RND는 밴드에도 A가중이 적용되어 있습니다. A가중 밴드 순위는 무가중 저주파 크기와 다를 수 있으며, 가중치를 다시 적용하지 않습니다.",
    "안내용 주파수 구간은 프로그램의 실무 분류입니다. 방진·차음 설계, 법정 기준 또는 실제 저감량 판정은 제공하지 않습니다."
  ];

  const GROUPS = [
    {
      max: 125,
      key: "low",
      label: "저주파 중심 · 125 Hz 이하",
      summary: "긴 파장의 저음은 틈과 모서리를 통해 전달되기 쉬우므로, 발생원과 구조 진동 경로부터 확인합니다.",
      hypotheses: [
        "팬·모터·펌프·압축기 등 회전체의 가동 상태와 선택 밴드 변화가 함께 움직이는지 확인합니다.",
        "바닥·벽·배관으로 전달되는 진동 또는 방 안의 위치별 공명 차이가 있는지 비교합니다."
      ],
      tiers: [
        {
          level: 1, title: "먼저 확인 · 유지보수",
          actions: [
            "정상 절차로 기기를 하나씩 정지·가동하며 같은 위치에서 재측정해 발생원 후보를 좁힙니다.",
            "기기를 정지한 상태에서 느슨한 커버·체결부·벽이나 가구와의 직접 접촉을 확인하고 제조사 유지보수 항목을 점검합니다."
          ],
          check: "가동·정지 또는 부하 변화에 따라 해당 밴드가 반복해서 달라지는지 기록합니다."
        },
        {
          level: 2, title: "전달 경로 · 배치 개선",
          actions: [
            "제조사가 허용하는 범위에서 벽·모서리와의 배치와 접촉 상태를 조정하고, 진동을 전달하는 단단한 연결부를 확인합니다.",
            "이미 설치된 방진 지지부가 눌리거나 우회 접촉으로 연결돼 있지 않은지 점검합니다. 얇은 흡음재나 낮은 칸막이만으로 저음을 차단할 수 있다고 가정하지 않습니다."
          ],
          check: "작업·생활 위치의 밴드 Leq를 비교하고, 필요하면 구조물 진동도 별도로 측정해 공기 전달음과 구분합니다."
        },
        {
          level: 3, title: "방진 · 차음 전문 설계",
          actions: [
            "기기 질량·하중 배분·가진 주파수에 맞춘 방진 마운트와 배관의 유연 연결을 설계합니다. 임의의 고무 패드는 공진으로 진동을 키울 수 있어 선정 근거가 필요합니다.",
            "공기 전달음이 주요 경로라면 틈과 진동 우회 경로를 관리한 차음 인클로저를 검토하고, 냉각·환기 경로는 소음기 등을 포함해 함께 설계합니다."
          ],
          check: "실제 설치 상태에서 밴드별 삽입 전후 차이와 전체 레벨, 진동 전달 및 냉각 성능을 재확인합니다."
        }
      ]
    },
    {
      max: 500,
      key: "low-mid",
      label: "중저주파 중심 · 125 Hz 초과~500 Hz",
      summary: "패널·지지 구조의 진동과 공기 전달음을 구분한 뒤, 공진·접촉·전달 경로를 순서대로 점검합니다.",
      hypotheses: [
        "커버·판넬·덕트의 진동이나 부품 접촉이 기기 운전과 함께 변하는지 확인합니다.",
        "팬·공기 유동 또는 다른 발생원이 같은 밴드에 함께 포함되는지 기기별 가동 비교로 확인합니다."
      ],
      tiers: [
        {
          level: 1, title: "먼저 확인 · 유지보수",
          actions: [
            "기기별 가동·정지와 회전수·부하 조건을 기록하며 같은 위치에서 재측정합니다.",
            "정지 상태에서 커버 체결, 지지부, 부품 간 접촉과 제조사 지정 유지보수 상태를 점검합니다."
          ],
          check: "수리 전후 해당 밴드와 전체 Leq가 같은 운전 조건에서 변하는지 확인합니다."
        },
        {
          level: 2, title: "국부 진동 · 전달 경로 개선",
          actions: [
            "진동을 방사하는 패널이 확인되면 제진·보강을 검토하고, 기기와 벽·구조물의 접촉 경로를 줄입니다.",
            "공기 전달음이 지배적이면 틈새를 관리하는 국부 커버나 덕트 소음기를 검토합니다. 흡음재는 해당 밴드의 성능 자료를 확인해 선택합니다."
          ],
          check: "가장 크게 진동하는 부위와 실제 수음 위치의 변화가 함께 줄어드는지 비교합니다."
        },
        {
          level: 3, title: "공진 · 방진 · 인클로저 설계",
          actions: [
            "추가 진동 측정이나 더 좁은 밴드 분석으로 공진 후보를 확인하고, 지지 강성·감쇠·회전 조건 변경을 설계 검토합니다.",
            "기계와 인클로저의 진동 분리, 차음 패널, 내부 흡음과 환기 소음 처리를 함께 설계합니다."
          ],
          check: "개선 뒤 다른 주파수로 공진이 옮겨가거나 전체 레벨이 증가하지 않았는지 전 밴드를 확인합니다."
        }
      ]
    },
    {
      max: 2000,
      key: "mid",
      label: "중주파 중심 · 500 Hz 초과~2 kHz",
      summary: "발생원 유지보수 후 직접 전달음과 실내 반사음을 구분해 차음·흡음을 조합합니다.",
      hypotheses: [
        "마찰·접촉·팬·기어·공기 유동 등 운전 요소가 선택 밴드에 기여하는지 분리 측정합니다.",
        "벽·천장 반사 때문에 떨어진 위치에서도 소음이 유지되는지 위치별로 확인합니다."
      ],
      tiers: [
        {
          level: 1, title: "먼저 확인 · 유지보수",
          actions: [
            "운전 조건을 고정하고 발생원 후보를 하나씩 분리해 확인합니다.",
            "제조사 절차에 따라 마찰·접촉·헐거움·팬 오염이나 손상을 점검하고 가능한 유지보수를 우선합니다."
          ],
          check: "주변 대화와 다른 기기의 영향을 줄인 반복 측정에서 같은 경향이 나타나는지 확인합니다."
        },
        {
          level: 2, title: "차폐 · 반사 경로 개선",
          actions: [
            "공기 전달음이면 발생원 또는 수음 위치 가까이에 충분한 크기의 차음판을 검토해 직접 경로를 가립니다.",
            "실내 반사음이 크면 발생원 쪽 차음판 면이나 반사면에 적합한 흡음 처리를 검토합니다. 흡음과 외부로 새는 소리를 막는 차음은 역할이 다릅니다."
          ],
          check: "수음 위치에서 직접 경로가 실제로 차폐되는지와 주변 반사 경로를 함께 확인합니다."
        },
        {
          level: 3, title: "발생원 교체 · 인클로저 설계",
          actions: [
            "동일 성능의 저소음 부품·기기 또는 저소음 공정으로 교체하는 방안을 비교합니다.",
            "차음 커버의 틈새·개구부·환기와 내부 흡음, 진동 분리를 함께 설계해 설치 뒤 성능을 검증합니다."
          ],
          check: "선택 밴드뿐 아니라 전체 Leq와 작업·기기 성능을 같은 조건에서 비교합니다."
        }
      ]
    },
    {
      max: 8000,
      key: "high",
      label: "고주파 중심 · 2 kHz 초과~8 kHz",
      summary: "누설·마찰·분사 등 발생원 후보를 확인하고, 직접 경로와 작은 개구부를 관리하는 개선안을 우선 검토합니다.",
      hypotheses: [
        "공기 누설·배기·분사 또는 팬·베어링 등에서의 마찰이 있는지 현장 상태와 비교합니다.",
        "특정 틈이나 개구부 주변에서 레벨이 커지는지 위치를 바꿔 확인합니다. 주파수만으로 고장 여부를 단정하지 않습니다."
      ],
      tiers: [
        {
          level: 1, title: "먼저 확인 · 유지보수",
          actions: [
            "같은 가동 조건에서 발생원 후보를 분리하고, 정지 상태의 체결·마찰·손상 점검을 수행합니다.",
            "압축공기를 사용하는 설비라면 누설점과 기존 배기 소음기의 막힘·파손을 제조사 절차로 확인합니다."
          ],
          check: "수리나 유지보수 직후 동일 조건에서 해당 밴드가 반복해서 줄어드는지 확인합니다."
        },
        {
          level: 2, title: "개구부 · 직접 전달 경로 개선",
          actions: [
            "발생원이 확인되면 사양이 맞는 저소음 노즐·배기 소음기와 국부 차음 커버를 비교합니다.",
            "발생원 또는 수음 위치 가까운 차음판과 발생원 쪽 흡음 처리를 검토하고, 틈으로 우회하는 경로를 확인합니다."
          ],
          check: "소음 처리 후 유량·배압·냉각·운전 성능이 필요한 범위에 유지되는지 확인합니다."
        },
        {
          level: 3, title: "저소음 공정 · 맞춤 차음 설계",
          actions: [
            "고주파를 만드는 분사·충돌·마찰 공정의 대체 또는 저소음 부품 적용을 검토합니다.",
            "틈·점검문·배기 경로와 내부 흡음을 포함한 인클로저를 설계하고 실제 설치 후 밴드별 성능을 확인합니다."
          ],
          check: "전체 운전 범위에서 선택 밴드·전체 Leq·공정 성능을 함께 측정해 개선안을 확정합니다."
        }
      ]
    },
    {
      max: Infinity,
      key: "upper-high",
      label: "상단 고주파 중심 · 8 kHz 초과",
      summary: "측정계의 유효 주파수 범위와 반복성을 먼저 확인한 뒤, 고주파 발생원과 직접 전달 경로를 검토합니다.",
      hypotheses: [
        "공기 유동·분사·마찰 등의 기여가 있는지 가동 비교로 확인합니다.",
        "마이크 방향·측정 위치·반사면·풍잡음 변화가 측정값에 영향을 주는지 확인합니다."
      ],
      tiers: [
        {
          level: 1, title: "계측 범위 · 반복성 확인",
          actions: [
            "마이크와 분석기의 해당 밴드 유효 범위, 교정 상태 및 설치 방향을 확인합니다.",
            "동일 위치·방향·운전 조건에서 반복 측정하고 배경 소음과 비교해 유의한 기여인지 판단합니다."
          ],
          check: "한 번의 높은 값이나 낮은 값보다 반복 측정의 일관성을 먼저 확인합니다."
        },
        {
          level: 2, title: "국부 발생원 · 차폐 점검",
          actions: [
            "확인된 누설·배기·마찰 부위를 제조사 절차에 맞춰 점검하고 가능한 발생원 개선을 우선합니다.",
            "직접 경로를 가리는 국부 커버·차음판과 해당 밴드 성능이 확인된 흡음 처리를 검토합니다."
          ],
          check: "측정 방향과 거리 차이로 생긴 변화가 개선 효과로 잘못 계산되지 않았는지 확인합니다."
        },
        {
          level: 3, title: "추가 계측 · 맞춤 설계",
          actions: [
            "필요하면 더 좁은 밴드 분석과 적합한 계측기로 발생 기전을 확인합니다.",
            "확인된 기전에 맞춰 저소음 부품·공정 또는 개구부와 환기까지 고려한 차음 구조를 설계합니다."
          ],
          check: "검증된 계측 조건에서 개선 전후의 전 밴드와 전체 레벨을 비교합니다."
        }
      ]
    }
  ];

  function forFrequency(frequencyHz) {
    if (typeof frequencyHz !== "number" || !Number.isFinite(frequencyHz) || frequencyHz <= 0) {
      throw new RangeError("주파수는 0보다 큰 유한한 숫자(Hz)여야 합니다.");
    }
    const group = GROUPS.find(function (item) { return frequencyHz <= item.max; });
    // Return new arrays/objects so consumers cannot mutate later calls.
    return {
      frequencyHz: frequencyHz,
      rangeKey: group.key,
      rangeLabel: group.label,
      summary: group.summary,
      hypotheses: group.hypotheses.slice(),
      tiers: group.tiers.map(function (tier) {
        return { level: tier.level, title: tier.title, actions: tier.actions.slice(), check: tier.check };
      }),
      verification: COMMON_VERIFICATION.slice(),
      limits: COMMON_LIMITS.slice(),
      sources: SOURCES.map(function (source) { return Object.assign({}, source); })
    };
  }

  return Object.freeze({
    version: "1.0.0",
    forFrequency: forFrequency,
    getGuidance: forFrequency,
    sources: Object.freeze(SOURCES.map(function (source) { return Object.freeze(Object.assign({}, source)); }))
  });
});
