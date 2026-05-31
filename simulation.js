const CONSTANTS = {
  NUM_TEETH: 24,
  MODULE: 4,
  PRESSURE_ANGLE: 20 * Math.PI / 180,
  YOUNGS_MODULUS: 210e9,
  POISSON_RATIO: 0.3,
  HARDNESS: 350,
  BASE_WEAR_COEFFICIENT: 10,
  PI_STRESS_COEFF: 22e-9,
  CONTACT_RATIO: 1.6,
  CRITICAL_WEAR_DEPTH: 100
};

const LUBRICATION_REGIMES = {
  FULL_FILM: 'full_film',
  MIXED: 'mixed',
  BOUNDARY: 'boundary',
  DRY: 'dry'
};

const FRICTION_MODEL = {
  BOUNDARY: {
    HERSHEY_CONSTANT: 0.1,
    ROUGHNESS_SENSITIVITY: 0.15,
    MIN_FRICTION: 0.05,
    MAX_FRICTION: 0.8
  },
  EHL: {
    COEFFICIENT: 0.001,
    EXPONENT: 0.25
  }
};

const WEAR_MODEL = {
  ARCHARD: {
    COEFFICIENT: 1e-6,
    HARDNESS_EXPONENT: -0.8
  },
  ASERITY_INTERACTION: {
    CONTACT_FACTOR: 0.7,
    PLASTICITY_INDEX: 1.5
  }
};

const Roughness = {
  calculateCompositeRMS(rms1, rms2) {
    return Math.sqrt(rms1 * rms1 + rms2 * rms2);
  },

  calculatePeakToValley(rms, kurtosis = 3) {
    return rms * (4 + 0.5 * kurtosis);
  },

  calculateAsperityDensity(rms) {
    return Math.exp(-0.5 * Math.log(rms * 1e6)) * 1e9;
  },

  calculatePlasticityIndex(youngsModulus, hardness, rms, asperityRadius = 10e-6) {
    const Eeq = youngsModulus / (2 * (1 - CONSTANTS.POISSON_RATIO * CONSTANTS.POISSON_RATIO));
    const asperitySlope = rms / asperityRadius;
    return (2 * Eeq * asperitySlope) / (Math.PI * hardness);
  }
};

const FilmThickness = {
  calculateEHLFilmThickness(speed, viscosity, load) {
    const R = CONSTANTS.MODULE * CONSTANTS.NUM_TEETH / 2 / 1000;
    const omega = speed * 2 * Math.PI / 60;
    const u = omega * R;
    const w = load / (CONSTANTS.MODULE / 1000 * Math.PI);
    const Eeq = CONSTANTS.YOUNGS_MODULUS / (2 * (1 - CONSTANTS.POISSON_RATIO * CONSTANTS.POISSON_RATIO));
    const G = CONSTANTS.PI_STRESS_COEFF * Eeq;
    const U = (viscosity * u) / (Eeq * R);
    const W = w / (Eeq * R);

    const hmin = 2.65 * Math.pow(Math.max(U, 1e-20), 0.7) * 
                 Math.pow(G, 0.54) * 
                 Math.pow(Math.max(W, 1e-20), -0.13) * R;
    return Math.max(hmin * 1e6, 0.001);
  },

  calculateCentralFilmThickness(speed, viscosity, load) {
    const R = CONSTANTS.MODULE * CONSTANTS.NUM_TEETH / 2 / 1000;
    const omega = speed * 2 * Math.PI / 60;
    const u = omega * R;
    const w = load / (CONSTANTS.MODULE / 1000 * Math.PI);
    const Eeq = CONSTANTS.YOUNGS_MODULUS / (2 * (1 - CONSTANTS.POISSON_RATIO * CONSTANTS.POISSON_RATIO));
    const G = CONSTANTS.PI_STRESS_COEFF * Eeq;
    const U = (viscosity * u) / (Eeq * R);
    const W = w / (Eeq * R);

    const hc = 3.06 * Math.pow(Math.max(U, 1e-20), 0.69) *
               Math.pow(G, 0.56) *
               Math.pow(Math.max(W, 1e-20), -0.10) * R;
    return Math.max(hc * 1e6, 0.001);
  },

  calculateFilmPressure(load) {
    const R = CONSTANTS.MODULE * CONSTANTS.NUM_TEETH / 2 / 1000;
    const b = CONSTANTS.MODULE / 1000 * Math.PI;
    const p0 = Math.sqrt(load * CONSTANTS.YOUNGS_MODULUS / 
               (2 * Math.PI * (1 - CONSTANTS.POISSON_RATIO * CONSTANTS.POISSON_RATIO) * R * b));
    return p0 / 1e6;
  }
};

const LambdaRatio = {
  calculate(filmThickness, rmsRoughness1, rmsRoughness2) {
    const compositeRMS = Roughness.calculateCompositeRMS(rmsRoughness1, rmsRoughness2);
    return Math.max(filmThickness / compositeRMS, 0.01);
  },

  getInterpretation(lambda) {
    if (lambda > 3) return { regime: 'full_film', description: '完全弹流润滑，表面完全分离' };
    if (lambda > 1.5) return { regime: 'mixed', description: '混合润滑，部分微凸体接触' };
    if (lambda > 0.5) return { regime: 'boundary', description: '边界润滑，主要微凸体接触' };
    return { regime: 'dry', description: '干摩擦，直接表面接触' };
  }
};

const LubricationRegime = {
  determine(lambda) {
    if (lambda > 3) return LUBRICATION_REGIMES.FULL_FILM;
    if (lambda > 1.5) return LUBRICATION_REGIMES.MIXED;
    if (lambda > 0.5) return LUBRICATION_REGIMES.BOUNDARY;
    return LUBRICATION_REGIMES.DRY;
  },

  getRegimeProperties(regime, lambda) {
    const properties = {
      [LUBRICATION_REGIMES.FULL_FILM]: {
        asperityContactRatio: 0.01 + 0.02 * Math.max(0, 3 - lambda),
        frictionCoefficient: 0.005 + 0.005 * Math.exp(-lambda / 2),
        wearModifier: 0.01 * Math.exp(-0.5 * (lambda - 3))
      },
      [LUBRICATION_REGIMES.MIXED]: {
        asperityContactRatio: 0.03 + 0.3 * (3 - lambda) / 1.5,
        frictionCoefficient: 0.01 + 0.04 * (3 - lambda) / 1.5,
        wearModifier: 0.01 + 0.3 * (3 - lambda) / 1.5
      },
      [LUBRICATION_REGIMES.BOUNDARY]: {
        asperityContactRatio: 0.33 + 0.37 * (1.5 - lambda),
        frictionCoefficient: 0.05 + 0.1 * (1.5 - lambda),
        wearModifier: 0.31 + 0.69 * (1.5 - lambda)
      },
      [LUBRICATION_REGIMES.DRY]: {
        asperityContactRatio: Math.min(0.7 + 0.3 * Math.max(0, 0.5 - lambda), 1.0),
        frictionCoefficient: 0.15 + 0.2 * Math.max(0, 0.5 - lambda),
        wearModifier: 1.0
      }
    };
    return properties[regime] || properties[LUBRICATION_REGIMES.MIXED];
  }
};

const BoundaryFriction = {
  calculateCoefficient(lambda, rmsRoughness, hardness, filmPressure) {
    const regime = LubricationRegime.determine(lambda);
    
    if (regime === LUBRICATION_REGIMES.FULL_FILM) {
      return FRICTION_MODEL.EHL.COEFFICIENT * Math.pow(lambda, -FRICTION_MODEL.EHL.EXPONENT);
    }

    const compositeRMS = Roughness.calculateCompositeRMS(rmsRoughness, rmsRoughness);
    const plasticityIndex = Roughness.calculatePlasticityIndex(
      CONSTANTS.YOUNGS_MODULUS, hardness, compositeRMS * 1e-6
    );

    let boundaryFriction = FRICTION_MODEL.BOUNDARY.MIN_FRICTION;
    
    boundaryFriction += FRICTION_MODEL.BOUNDARY.ROUGHNESS_SENSITIVITY * (compositeRMS - 0.1);
    
    const contactPressureFactor = Math.min(filmPressure / 1000, 1.0);
    boundaryFriction += 0.05 * contactPressureFactor;

    if (plasticityIndex > WEAR_MODEL.ASERITY_INTERACTION.PLASTICITY_INDEX) {
      boundaryFriction *= 1.3;
    }

    if (regime === LUBRICATION_REGIMES.BOUNDARY) {
      boundaryFriction *= 1 + 0.3 * (1.5 - lambda);
    } else if (regime === LUBRICATION_REGIMES.DRY) {
      boundaryFriction *= 1 + 0.5 * Math.max(0, 0.5 - lambda);
    }

    return Math.max(FRICTION_MODEL.BOUNDARY.MIN_FRICTION, 
                    Math.min(boundaryFriction, FRICTION_MODEL.BOUNDARY.MAX_FRICTION));
  },

  calculateHersheyNumber(slidingVelocity, viscosity, shearStress) {
    if (shearStress === 0) return 0;
    return (viscosity * slidingVelocity) / shearStress;
  }
};

const WearCalculation = {
  calculateArchardWear(load, slidingDistance, hardness, lambda, regime) {
    const regimeProps = LubricationRegime.getRegimeProperties(regime, lambda);
    const effectiveWearCoeff = CONSTANTS.BASE_WEAR_COEFFICIENT * regimeProps.wearModifier;
    return effectiveWearCoeff * load * slidingDistance / hardness;
  },

  calculateAsperityWear(asperityLoad, lambda, rmsRoughness, hardness) {
    const compositeRMS = Roughness.calculateCompositeRMS(rmsRoughness, rmsRoughness);
    const asperityRadius = 10e-6;
    const contactRadius = Math.sqrt(asperityRadius * compositeRMS * 1e-6);
    const asperityContactArea = Math.PI * contactRadius * contactRadius;
    
    const asperityDensity = Roughness.calculateAsperityDensity(compositeRMS);
    const contactCount = Math.max(1, asperityDensity * asperityContactArea * 1e12);
    
    const wearPerAsperity = asperityLoad / contactCount * 
                            WEAR_MODEL.ARCHARD.COEFFICIENT / hardness *
                            Math.pow(lambda, -0.5);
    
    return wearPerAsperity * contactCount * 0.1;
  },

  calculateTotalWear(normalLoad, slidingDistance, hardness, lambda, rmsRoughness, filmPressure) {
    const regime = LubricationRegime.determine(lambda);
    const regimeProps = LubricationRegime.getRegimeProperties(regime, lambda);
    
    const fluidLoad = normalLoad * (1 - regimeProps.asperityContactRatio);
    const asperityLoad = normalLoad * regimeProps.asperityContactRatio;
    
    const archardWear = WearCalculation.calculateArchardWear(normalLoad, slidingDistance, hardness, lambda, regime);
    const asperityWear = WearCalculation.calculateAsperityWear(asperityLoad, lambda, rmsRoughness, hardness);
    
    return archardWear + asperityWear * 0.5;
  }
};

const WearDistribution = {
  createProfile(wearDepths) {
    const n = wearDepths.length;
    const sum = wearDepths.reduce((a, b) => a + b, 0);
    const mean = sum / n;

    let variance = 0, skewSum = 0, kurtSum = 0;
    wearDepths.forEach(d => {
      const diff = d - mean;
      variance += diff * diff;
      skewSum += diff * diff * diff;
      kurtSum += diff * diff * diff * diff;
    });

    variance /= n;
    const stdDev = Math.sqrt(variance);
    const skewness = stdDev > 0 ? skewSum / (n * Math.pow(stdDev, 3)) : 0;
    const kurtosis = stdDev > 0 ? kurtSum / (n * Math.pow(stdDev, 4)) - 3 : 0;

    const sorted = [...wearDepths].sort((a, b) => a - b);
    const p25 = sorted[Math.floor(n * 0.25)];
    const p50 = sorted[Math.floor(n * 0.5)];
    const p75 = sorted[Math.floor(n * 0.75)];
    const p90 = sorted[Math.floor(n * 0.9)];

    return {
      maxDepth: Math.max(...wearDepths),
      minDepth: Math.min(...wearDepths),
      avgDepth: mean,
      medianDepth: p50,
      stdDev: stdDev,
      variance: variance,
      skewness: skewness,
      kurtosis: kurtosis,
      range: Math.max(...wearDepths) - Math.min(...wearDepths),
      percentiles: { p25, p50, p75, p90 },
      coefficientOfVariation: mean > 0 ? stdDev / mean : 0,
      wearRate: 0,
      accumulatedCycles: 0
    };
  },

  updateProfile(profile, wearDepths, time, speed) {
    const newProfile = this.createProfile(wearDepths);
    newProfile.wearRate = time > 0 ? newProfile.avgDepth / time : 0;
    newProfile.accumulatedCycles = time * speed / 60;
    return newProfile;
  },

  createDistributionEntry(toothIndex, wearDepth, wearRate, filmPressure, filmThickness, lambda, regime) {
    return {
      tooth: toothIndex,
      wearDepth: wearDepth,
      wearRate: wearRate,
      filmPressure: filmPressure,
      filmThickness: filmThickness,
      lambdaRatio: lambda,
      lubricationRegime: regime,
      timestamp: Date.now()
    };
  },

  serializeForStorage(profile, distribution, history) {
    return {
      profile: {
        maxDepth: profile.maxDepth,
        minDepth: profile.minDepth,
        avgDepth: profile.avgDepth,
        medianDepth: profile.medianDepth,
        stdDev: profile.stdDev,
        variance: profile.variance,
        skewness: profile.skewness,
        kurtosis: profile.kurtosis,
        range: profile.range,
        percentiles: profile.percentiles,
        coefficientOfVariation: profile.coefficientOfVariation,
        wearRate: profile.wearRate,
        accumulatedCycles: profile.accumulatedCycles
      },
      distribution: distribution.map(d => ({
        tooth: d.tooth,
        wearDepth: d.wearDepth,
        wearRate: d.wearRate,
        filmPressure: d.filmPressure,
        filmThickness: d.filmThickness,
        lambdaRatio: d.lambdaRatio,
        lubricationRegime: d.lubricationRegime
      })),
      history: history ? history.slice(-100).map(h => ({
        time: h.time,
        totalWear: h.totalWear,
        avgWear: h.avgWear,
        wearRate: h.wearRate,
        avgLambda: h.avgLambda,
        efficiency: h.efficiency,
        dominantRegime: h.dominantRegime
      })) : []
    };
  }
};

const Efficiency = {
  calculate(speed, torque, avgLambda, avgRegime, rmsRoughness, hardness, filmPressure) {
    const omega = speed * 2 * Math.PI / 60;
    const powerIn = Math.max(torque * omega, 1);
    
    const frictionCoeff = BoundaryFriction.calculateCoefficient(
      avgLambda, rmsRoughness, hardness, filmPressure
    );

    const R = CONSTANTS.MODULE * CONSTANTS.NUM_TEETH / 2 / 1000;
    const load = torque / R;
    const slidingSpeed = omega * R;

    const frictionLoss = frictionCoeff * load * slidingSpeed;
    const windageLoss = 0.001 * omega * omega * 0.01;
    const churningLoss = speed > 100 ? 0.0005 * omega * 0.1 : 0;
    
    const totalLoss = frictionLoss + windageLoss + churningLoss;

    return Math.max(0.7, Math.min(0.999, 1 - totalLoss / powerIn));
  }
};

const TribologyModel = {
  CONSTANTS,
  LUBRICATION_REGIMES,
  FRICTION_MODEL,
  WEAR_MODEL,
  Roughness,
  FilmThickness,
  LambdaRatio,
  LubricationRegime,
  BoundaryFriction,
  WearCalculation,
  WearDistribution,
  Efficiency,

  initState() {
    return {
      time: 0,
      angularPosition: 0,
      wearDepths: new Array(24).fill(0),
      wearRates: new Array(24).fill(0),
      filmPressures: new Array(24).fill(0),
      filmThicknesses: new Array(24).fill(0),
      centralFilmThicknesses: new Array(24).fill(0),
      lambdaRatios: new Array(24).fill(0),
      lubricationRegimes: new Array(24).fill(LUBRICATION_REGIMES.FULL_FILM),
      asperityLoads: new Array(24).fill(0),
      frictionCoefficients: new Array(24).fill(0),
      accumulatedWear: 0,
      totalWearDepth: 0,
      efficiency: 0.98,
      wearHistory: [],
      wearProfileParams: WearDistribution.createProfile(new Array(24).fill(0)),
      tribologySummary: {
        avgLambda: 0,
        avgFilmThickness: 0,
        avgCentralFilmThickness: 0,
        avgFrictionCoefficient: 0,
        dominantRegime: LUBRICATION_REGIMES.FULL_FILM,
        regimeDistribution: {
          [LUBRICATION_REGIMES.FULL_FILM]: 0,
          [LUBRICATION_REGIMES.MIXED]: 0,
          [LUBRICATION_REGIMES.BOUNDARY]: 0,
          [LUBRICATION_REGIMES.DRY]: 0
        },
        totalAsperityLoad: 0,
        totalFluidLoad: 0
      }
    };
  },

  calculateMeshFactor(relativeAngle) {
    const toothPitch = 2 * Math.PI / CONSTANTS.NUM_TEETH;
    const contactWidth = toothPitch * CONSTANTS.CONTACT_RATIO;
    const normAngle = ((relativeAngle % toothPitch) + toothPitch) % toothPitch;

    if (normAngle < contactWidth) {
      const t = normAngle / contactWidth;
      return Math.sin(t * Math.PI) * 0.5 + 0.5;
    }
    return 0.01;
  },

  stepSimulation(state, params, dt) {
    const speed = params.rotationSpeed || 1500;
    const torque = params.torque || 2000;
    const viscosity = params.oilViscosity || 0.08;
    const rmsRoughness = params.rmsRoughness || 0.8;

    const omega = speed * 2 * Math.PI / 60;
    state.angularPosition += omega * dt;
    if (state.angularPosition > 2 * Math.PI) {
      state.angularPosition -= 2 * Math.PI;
    }

    const R = CONSTANTS.MODULE * CONSTANTS.NUM_TEETH / 2;
    const load = torque / R;
    const slidingDistance = omega * 0.002 * dt;

    let totalWearIncrement = 0;
    let totalFilmThickness = 0;
    let totalCentralFilmThickness = 0;
    let totalLambda = 0;
    let totalAsperityLoad = 0;
    let totalFluidLoad = 0;
    let totalFrictionCoeff = 0;
    let activeTeeth = 0;

    const regimeCounts = {
      [LUBRICATION_REGIMES.FULL_FILM]: 0,
      [LUBRICATION_REGIMES.MIXED]: 0,
      [LUBRICATION_REGIMES.BOUNDARY]: 0,
      [LUBRICATION_REGIMES.DRY]: 0
    };

    const newWearDistribution = [];

    for (let i = 0; i < CONSTANTS.NUM_TEETH; i++) {
      const toothAngle = (i / CONSTANTS.NUM_TEETH) * 2 * Math.PI;
      const relativeAngle = (state.angularPosition - toothAngle) % (2 * Math.PI);
      const meshFactor = this.calculateMeshFactor(relativeAngle);

      if (meshFactor > 0.05) {
        activeTeeth++;
        const localLoad = load * meshFactor;
        const hertzPressure = FilmThickness.calculateFilmPressure(localLoad);
        const filmThickness = FilmThickness.calculateEHLFilmThickness(speed, viscosity, localLoad);
        const centralFilmThickness = FilmThickness.calculateCentralFilmThickness(speed, viscosity, localLoad);

        const lambda = LambdaRatio.calculate(filmThickness, rmsRoughness, rmsRoughness);
        const regime = LubricationRegime.determine(lambda);
        regimeCounts[regime]++;

        const regimeProps = LubricationRegime.getRegimeProperties(regime, lambda);
        const asperityLoad = localLoad * regimeProps.asperityContactRatio;
        const fluidLoad = localLoad * (1 - regimeProps.asperityContactRatio);
        const frictionCoeff = BoundaryFriction.calculateCoefficient(
          lambda, rmsRoughness, CONSTANTS.HARDNESS, hertzPressure
        );

        const wearDepth = WearCalculation.calculateTotalWear(
          asperityLoad * meshFactor, slidingDistance, 
          CONSTANTS.HARDNESS, lambda, rmsRoughness, hertzPressure
        );

        state.filmThicknesses[i] = filmThickness;
        state.centralFilmThicknesses[i] = centralFilmThickness;
        state.filmPressures[i] = hertzPressure * meshFactor;
        state.lambdaRatios[i] = lambda;
        state.lubricationRegimes[i] = regime;
        state.asperityLoads[i] = asperityLoad;
        state.frictionCoefficients[i] = frictionCoeff;
        state.wearDepths[i] += wearDepth;
        state.wearRates[i] = wearDepth / dt;
        totalWearIncrement += wearDepth;

        totalFilmThickness += filmThickness;
        totalCentralFilmThickness += centralFilmThickness;
        totalLambda += lambda;
        totalAsperityLoad += asperityLoad;
        totalFluidLoad += fluidLoad;
        totalFrictionCoeff += frictionCoeff;

        newWearDistribution.push(
          WearDistribution.createDistributionEntry(
            i, wearDepth, state.wearRates[i], hertzPressure * meshFactor, 
            filmThickness, lambda, regime
          )
        );
      } else {
        state.filmPressures[i] *= 0.95;
        state.filmThicknesses[i] = state.filmThicknesses[i] * 0.9 + 0.1;
        state.centralFilmThicknesses[i] = state.centralFilmThicknesses[i] * 0.9 + 0.1;
        state.wearRates[i] *= 0.9;
        state.frictionCoefficients[i] *= 0.95;
      }
    }

    state.accumulatedWear += totalWearIncrement;
    state.totalWearDepth = Math.max(...state.wearDepths);

    if (activeTeeth > 0) {
      const avgFilmThickness = totalFilmThickness / activeTeeth;
      const avgCentralFilmThickness = totalCentralFilmThickness / activeTeeth;
      const avgLambda = totalLambda / activeTeeth;
      const avgFrictionCoeff = totalFrictionCoeff / activeTeeth;

      let dominantRegime = LUBRICATION_REGIMES.FULL_FILM;
      let maxCount = 0;
      for (const [regime, count] of Object.entries(regimeCounts)) {
        if (count > maxCount) {
          maxCount = count;
          dominantRegime = regime;
        }
      }

      const avgFilmPressure = state.filmPressures.reduce((a, b) => a + b, 0) / CONSTANTS.NUM_TEETH;
      state.efficiency = Efficiency.calculate(
        speed, torque, avgLambda, dominantRegime, rmsRoughness, 
        CONSTANTS.HARDNESS, avgFilmPressure
      );

      state.tribologySummary = {
        avgLambda: avgLambda,
        avgFilmThickness: avgFilmThickness,
        avgCentralFilmThickness: avgCentralFilmThickness,
        avgFrictionCoefficient: avgFrictionCoeff,
        dominantRegime: dominantRegime,
        regimeDistribution: regimeCounts,
        totalAsperityLoad: totalAsperityLoad,
        totalFluidLoad: totalFluidLoad,
        loadShareRatio: totalFluidLoad > 0 ? totalAsperityLoad / totalFluidLoad : 1
      };

      state.avgLambda = avgLambda;
      state.avgFilmThickness = avgFilmThickness;
      state.dominantRegime = dominantRegime;
      state.regimeDistribution = regimeCounts;
    }

    state.wearProfileParams = WearDistribution.updateProfile(
      state.wearProfileParams, state.wearDepths, state.time, speed
    );

    state.wearHistory.push({
      time: state.time,
      totalWear: state.totalWearDepth,
      avgWear: state.wearProfileParams.avgDepth,
      wearRate: state.wearProfileParams.wearRate,
      avgLambda: state.tribologySummary.avgLambda,
      efficiency: state.efficiency,
      dominantRegime: state.tribologySummary.dominantRegime,
      frictionCoefficient: state.tribologySummary.avgFrictionCoefficient
    });

    if (state.wearHistory.length > 1000) {
      state.wearHistory = state.wearHistory.slice(-500);
    }

    state.currentWearDistribution = newWearDistribution;
    state.time += dt;
    return state;
  },

  getWearDistribution(state) {
    return state.wearDepths.map((d, i) => ({
      tooth: i,
      wearDepth: d,
      wearRate: state.wearRates[i],
      filmPressure: state.filmPressures[i],
      filmThickness: state.filmThicknesses[i],
      centralFilmThickness: state.centralFilmThicknesses[i],
      lambdaRatio: state.lambdaRatios[i],
      lubricationRegime: state.lubricationRegimes[i],
      asperityLoad: state.asperityLoads[i],
      frictionCoefficient: state.frictionCoefficients[i]
    }));
  },

  getTribologySnapshot(state) {
    return {
      time: state.time,
      wearProfile: state.wearProfileParams,
      distribution: this.getWearDistribution(state),
      wearHistory: state.wearHistory.slice(-100),
      tribologySummary: state.tribologySummary,
      efficiency: state.efficiency,
      angularPosition: state.angularPosition
    };
  },

  getSerializableSnapshot(state) {
    return WearDistribution.serializeForStorage(
      state.wearProfileParams,
      this.getWearDistribution(state),
      state.wearHistory
    );
  },

  predictRemainingLife(state, criticalWearDepth = 100) {
    const currentWear = state.wearProfileParams.maxDepth;
    const wearRate = state.wearProfileParams.wearRate;
    
    if (wearRate <= 0 || currentWear >= criticalWearDepth) {
      return {
        remainingTime: 0,
        remainingCycles: 0,
        wearRateTrend: 'stable',
        confidence: 0,
        criticalDepth: criticalWearDepth
      };
    }

    const remainingDepth = criticalWearDepth - currentWear;
    const remainingTime = remainingDepth / wearRate;
    const remainingCycles = remainingTime * 1500 / 60;

    let trend = 'stable';
    let confidence = 0.7;
    
    if (state.wearHistory.length >= 20) {
      const recent = state.wearHistory.slice(-10);
      const older = state.wearHistory.slice(-20, -10);
      const recentRate = recent.reduce((a, b) => a + b.wearRate, 0) / 10;
      const olderRate = older.reduce((a, b) => a + b.wearRate, 0) / 10;
      
      if (recentRate > olderRate * 1.2) {
        trend = 'accelerating';
        confidence = 0.5;
        remainingTime *= 0.7;
      } else if (recentRate < olderRate * 0.8) {
        trend = 'decelerating';
        confidence = 0.6;
        remainingTime *= 1.2;
      }
    }

    return {
      remainingTime: Math.max(0, remainingTime),
      remainingCycles: Math.max(0, remainingCycles),
      wearRateTrend: trend,
      confidence: confidence,
      criticalDepth: criticalWearDepth,
      currentWear: currentWear,
      wearRate: wearRate
    };
  }
};

module.exports = TribologyModel;
