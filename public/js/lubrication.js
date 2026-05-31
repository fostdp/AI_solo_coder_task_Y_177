const LubricationModel = (function() {

    const CONFIG = {
        alpha: 22e-9,
        youngsModulus: 210e9,
        poissonRatio: 0.3,
        module: 4,
        numTeeth: 24
    };

    function calculateFilmThickness(speed, viscosity, load) {
        const R = CONFIG.module * CONFIG.numTeeth / 2;
        const omega = speed * 2 * Math.PI / 60;
        const u = omega * R;
        const w = load / (CONFIG.module * Math.PI * R);
        const Eeq = CONFIG.youngsModulus / (2 * (1 - CONFIG.poissonRatio * CONFIG.poissonRatio));
        const G = CONFIG.alpha * Eeq;
        const U = viscosity * u / (Eeq * R);
        const W = w / (Eeq * R);
        const hmin = 2.65 * Math.pow(U, 0.7) * Math.pow(G, 0.54) * Math.pow(W, -0.13) * R;
        return Math.max(hmin * 1e6, 0.01);
    }

    function calculateHertzPressure(load) {
        const R = CONFIG.module * CONFIG.numTeeth / 2;
        const b = CONFIG.module * Math.PI;
        const p0 = Math.sqrt(load * CONFIG.youngsModulus / (2 * Math.PI * (1 - CONFIG.poissonRatio * CONFIG.poissonRatio) * R * b));
        return p0 / 1e6;
    }

    function calculateSommerfeldNumber(speed, viscosity, load, clearance) {
        const R = CONFIG.module * CONFIG.numTeeth / 2;
        const omega = speed * 2 * Math.PI / 60;
        const N = omega / (2 * Math.PI);
        const r = R;
        const c = clearance || 0.001;
        return (viscosity * N * r * r * r) / (load * c * c);
    }

    function calculateFrictionCoefficient(sommerfeldNumber) {
        if (sommerfeldNumber < 0.001) {
            return 0.15;
        } else if (sommerfeldNumber < 0.01) {
            return 0.1 - 0.05 * (sommerfeldNumber - 0.001) / 0.009;
        } else if (sommerfeldNumber < 0.1) {
            return 0.05 - 0.03 * (sommerfeldNumber - 0.01) / 0.09;
        } else {
            return 0.02 - 0.01 * Math.min((sommerfeldNumber - 0.1) / 0.9, 1);
        }
    }

    function calculatePowerLoss(speed, torque, frictionCoeff) {
        const omega = speed * 2 * Math.PI / 60;
        const powerIn = torque * omega;
        const R = CONFIG.module * CONFIG.numTeeth / 2;
        const load = torque / R;
        const slidingSpeed = omega * R;
        const frictionLoss = frictionCoeff * load * slidingSpeed;
        return {
            inputPower: powerIn,
            frictionLoss: frictionLoss,
            efficiency: Math.max(0, Math.min(1, 1 - frictionLoss / powerIn))
        };
    }

    function assessLubricationRegime(filmThickness, rmsRoughness) {
        const lambda = filmThickness / (Math.sqrt(2) * rmsRoughness);

        if (lambda > 3) {
            return { regime: '全膜润滑', color: '#4caf50', description: '完全弹性流体动压润滑' };
        } else if (lambda > 1.5) {
            return { regime: '混合润滑', color: '#ffeb3b', description: '部分油膜承载，部分接触' };
        } else if (lambda > 0.5) {
            return { regime: '边界润滑', color: '#ff9800', description: '主要依靠边界膜润滑' };
        } else {
            return { regime: '干摩擦', color: '#f44336', description: '金属直接接触，严重磨损' };
        }
    }

    function calculateWearRate(load, slidingSpeed, hardness, lubricationRegime) {
        const wearCoefficients = {
            '全膜润滑': 1e-9,
            '混合润滑': 5e-8,
            '边界润滑': 1e-6,
            '干摩擦': 1e-4
        };
        const K = wearCoefficients[lubricationRegime] || 5e-8;
        return K * load * slidingSpeed / hardness;
    }

    function getLubricationStatus(speed, viscosity, load, rmsRoughness) {
        const filmThickness = calculateFilmThickness(speed, viscosity, load);
        const hertzPressure = calculateHertzPressure(load);
        const regime = assessLubricationRegime(filmThickness, rmsRoughness);
        const sommerfeld = calculateSommerfeldNumber(speed, viscosity, load);
        const frictionCoeff = calculateFrictionCoefficient(sommerfeld);
        const powerInfo = calculatePowerLoss(speed, load * CONFIG.module * CONFIG.numTeeth / 2, frictionCoeff);

        return {
            filmThickness,
            hertzPressure,
            regime,
            sommerfeld,
            frictionCoeff,
            ...powerInfo
        };
    }

    return {
        calculateFilmThickness,
        calculateHertzPressure,
        calculateSommerfeldNumber,
        calculateFrictionCoefficient,
        calculatePowerLoss,
        assessLubricationRegime,
        calculateWearRate,
        getLubricationStatus
    };
})();
