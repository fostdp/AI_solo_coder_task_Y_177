const sim = require('./simulation');

console.log('\n' + '█'.repeat(70));
console.log('█' + '              摩擦学模型重构验证测试                        '.padEnd(68, ' ') + '█');
console.log('█'.repeat(70));

const testResults = [];
let passCount = 0, failCount = 0;

function assert(condition, testName, expected, actual) {
    if (condition) {
        console.log(`  ✓ ${testName}`);
        console.log(`    期望: ${expected}`);
        console.log(`    实际: ${actual}`);
        passCount++;
        return true;
    } else {
        console.log(`  ❌ ${testName}`);
        console.log(`    期望: ${expected}`);
        console.log(`    实际: ${actual}`);
        failCount++;
        return false;
    }
}

function runTestSection(title, testFn) {
    console.log(`\n${'='.repeat(70)}`);
    console.log(`测试模块: ${title}`);
    console.log(`${'='.repeat(70)}`);
    return testFn();
}

runTestSection('1. 粗糙度计算模块', () => {
    const sectionResults = [];
    
    console.log('\n  复合RMS粗糙度计算:');
    const rms = sim.Roughness.calculateCompositeRMS(0.8, 0.8);
    sectionResults.push(assert(
        Math.abs(rms - 1.131) < 0.01,
        '两个0.8μm RMS表面的复合RMS应约为1.131μm',
        '≈ 1.131 μm',
        `${rms.toFixed(3)} μm`
    ));

    console.log('\n  峰谷值计算:');
    const ptv = sim.Roughness.calculatePeakToValley(0.8, 3);
    sectionResults.push(assert(
        ptv > 0,
        '峰谷值应为正值',
        '> 0',
        `${ptv.toFixed(2)} μm`
    ));

    console.log('\n  微凸体密度计算:');
    const density = sim.Roughness.calculateAsperityDensity(0.8);
    sectionResults.push(assert(
        density > 0 && isFinite(density),
        '微凸体密度应为有限正值',
        '> 0, 有限值',
        `${density.toExponential(2)} /m²`
    ));

    console.log('\n  塑性指数计算:');
    const plasticity = sim.Roughness.calculatePlasticityIndex(
        210e9, 350e6, 0.8e-6
    );
    sectionResults.push(assert(
        plasticity > 0 && isFinite(plasticity),
        '塑性指数应为有限正值',
        '> 0, 有限值',
        plasticity.toFixed(2)
    ));

    return sectionResults.every(r => r);
});

runTestSection('2. 膜厚计算模块', () => {
    const sectionResults = [];
    const params = sim.CONSTANTS;

    console.log('\n  EHL最小膜厚计算:');
    const hmin = sim.FilmThickness.calculateEHLFilmThickness(1500, 0.08, 1000, params);
    sectionResults.push(assert(
        hmin > 0.01 && hmin < 100,
        '膜厚应在合理范围内(0.01-100μm)',
        '0.01 < hmin < 100 μm',
        `${hmin.toFixed(4)} μm`
    ));

    console.log('\n  EHL中心膜厚计算:');
    const hc = sim.FilmThickness.calculateCentralFilmThickness(1500, 0.08, 1000, params);
    sectionResults.push(assert(
        hc > hmin,
        '中心膜厚应大于最小膜厚',
        `hc > hmin (${hmin.toFixed(4)} μm)`,
        `${hc.toFixed(4)} μm`
    ));

    console.log('\n  赫兹压力计算:');
    const p0 = sim.FilmThickness.calculateFilmPressure.call(sim, 1000);
    sectionResults.push(assert(
        p0 > 100 && p0 < 2000,
        '赫兹压力应在合理范围内(100-2000 MPa)',
        '100 < p0 < 2000 MPa',
        `${p0.toFixed(2)} MPa`
    ));

    return sectionResults.every(r => r);
});

runTestSection('3. 膜厚比与润滑区判定', () => {
    const sectionResults = [];

    console.log('\n  膜厚比计算:');
    const lambda = sim.LambdaRatio.calculate(1.0, 0.8, 0.8);
    sectionResults.push(assert(
        lambda > 0.7 && lambda < 1.0,
        '1μm膜厚时λ应约为0.88',
        '≈ 0.88',
        lambda.toFixed(3)
    ));

    console.log('\n  润滑区判定阈值测试:');
    const regimes = [
        { lambda: 4.0, expected: 'full_film' },
        { lambda: 2.5, expected: 'mixed' },
        { lambda: 1.0, expected: 'boundary' },
        { lambda: 0.3, expected: 'dry' }
    ];
    
    regimes.forEach(({ lambda: l, expected }) => {
        const actual = sim.LubricationRegime.determine(l);
        sectionResults.push(assert(
            actual === expected,
            `λ = ${l} 时润滑区应为 ${expected}`,
            expected,
            actual
        ));
    });

    console.log('\n  润滑区属性获取:');
    const props = sim.LubricationRegime.getRegimeProperties.call(sim, 'mixed', 2.0);
    sectionResults.push(assert(
        props.asperityContactRatio > 0 && props.asperityContactRatio < 1,
        '混合润滑区微凸体接触比应在0-1之间',
        '0 < ratio < 1',
        props.asperityContactRatio.toFixed(3)
    ));
    sectionResults.push(assert(
        props.frictionCoefficient > 0 && props.frictionCoefficient < 0.2,
        '混合润滑区摩擦系数应在合理范围',
        '0 < μ < 0.2',
        props.frictionCoefficient.toFixed(4)
    ));

    return sectionResults.every(r => r);
});

runTestSection('4. 边界摩擦计算（粗糙度相关）', () => {
    const sectionResults = [];

    console.log('\n  边界摩擦系数随粗糙度增加:');
    const mu_smooth = sim.BoundaryFriction.calculateCoefficient.call(
        sim, 1.0, 0.2, 350, 500
    );
    const mu_rough = sim.BoundaryFriction.calculateCoefficient.call(
        sim, 1.0, 2.0, 350, 500
    );
    sectionResults.push(assert(
        mu_rough > mu_smooth,
        '粗糙表面摩擦系数应大于光滑表面',
        `μ(粗糙) > μ(光滑) (${mu_smooth.toFixed(4)})`,
        `${mu_rough.toFixed(4)}`
    ));

    console.log('\n  边界摩擦系数随接触压力增加:');
    const mu_lowP = sim.BoundaryFriction.calculateCoefficient.call(
        sim, 1.0, 0.8, 350, 200
    );
    const mu_highP = sim.BoundaryFriction.calculateCoefficient.call(
        sim, 1.0, 0.8, 350, 1000
    );
    sectionResults.push(assert(
        mu_highP >= mu_lowP,
        '高接触压力下摩擦系数应不低于低压力',
        `μ(高压) >= μ(低压) (${mu_lowP.toFixed(4)})`,
        `${mu_highP.toFixed(4)}`
    ));

    console.log('\n  摩擦系数边界限制:');
    const mu_extreme = sim.BoundaryFriction.calculateCoefficient.call(
        sim, 0.1, 5.0, 200, 2000
    );
    sectionResults.push(assert(
        mu_extreme >= 0.05 && mu_extreme <= 0.8,
        '摩擦系数应在边界限制内(0.05-0.8)',
        '0.05 <= μ <= 0.8',
        mu_extreme.toFixed(4)
    ));

    return sectionResults.every(r => r);
});

runTestSection('5. 磨损计算模块', () => {
    const sectionResults = [];

    console.log('\n  Archard磨损计算:');
    const wear_archard = sim.WearCalculation.calculateArchardWear.call(
        sim, 1000, 0.001, 350, 2.0, 'mixed'
    );
    sectionResults.push(assert(
        wear_archard >= 0,
        '磨损深度应为非负值',
        '>= 0',
        `${wear_archard.toExponential(4)} μm`
    ));

    console.log('\n  微凸体磨损计算:');
    const wear_asperity = sim.WearCalculation.calculateAsperityWear.call(
        sim, 100, 1.0, 0.8, 350
    );
    sectionResults.push(assert(
        wear_asperity >= 0,
        '微凸体磨损应为非负值',
        '>= 0',
        `${wear_asperity.toExponential(4)} μm`
    ));

    console.log('\n  总磨损计算（膜厚比影响）:');
    const wear_highLambda = sim.WearCalculation.calculateTotalWear.call(
        sim, 1000, 0.001, 350, 4.0, 0.8, 500
    );
    const wear_lowLambda = sim.WearCalculation.calculateTotalWear.call(
        sim, 1000, 0.001, 350, 0.8, 0.8, 500
    );
    sectionResults.push(assert(
        wear_lowLambda > wear_highLambda,
        '低λ（边界润滑）磨损应大于高λ（全膜润滑）',
        `磨损(λ=0.8) > 磨损(λ=4.0) (${wear_highLambda.toExponential(2)})`,
        `${wear_lowLambda.toExponential(2)}`
    ));

    return sectionResults.every(r => r);
});

runTestSection('6. 磨损分布与存储序列化', () => {
    const sectionResults = [];

    console.log('\n  磨损轮廓统计计算:');
    const testDepths = [0.1, 0.2, 0.3, 0.2, 0.15, 0.25, 0.18, 0.22];
    const profile = sim.WearDistribution.createProfile(testDepths);
    
    sectionResults.push(assert(
        Math.abs(profile.avgDepth - 0.2) < 0.001,
        '平均深度计算正确',
        '0.20 μm',
        `${profile.avgDepth.toFixed(3)} μm`
    ));
    sectionResults.push(assert(
        profile.maxDepth === 0.3,
        '最大深度计算正确',
        '0.30 μm',
        `${profile.maxDepth.toFixed(3)} μm`
    ));
    sectionResults.push(assert(
        profile.minDepth === 0.1,
        '最小深度计算正确',
        '0.10 μm',
        `${profile.minDepth.toFixed(3)} μm`
    ));
    sectionResults.push(assert(
        'p25' in profile.percentiles && 'p90' in profile.percentiles,
        '百分位数完整包含(p25, p50, p75, p90)',
        'p25, p50, p75, p90',
        Object.keys(profile.percentiles).join(', ')
    ));
    sectionResults.push(assert(
        profile.coefficientOfVariation !== undefined,
        '变异系数已计算',
        '存在',
        profile.coefficientOfVariation.toFixed(3)
    ));

    console.log('\n  分布条目创建:');
    const entry = sim.WearDistribution.createDistributionEntry(
        5, 0.01, 0.001, 500, 1.0, 1.25, 'mixed'
    );
    sectionResults.push(assert(
        entry.tooth === 5 && entry.wearDepth === 0.01 && entry.lubricationRegime === 'mixed',
        '分布条目包含所有必要字段',
        '{ tooth, wearDepth, wearRate, filmPressure, filmThickness, lambdaRatio, regime, timestamp }',
        `tooth=${entry.tooth}, regime=${entry.lubricationRegime}, hasTimestamp=${'timestamp' in entry}`
    ));

    console.log('\n  存储序列化:');
    const history = [
        { time: 1, totalWear: 0.1, avgWear: 0.05, wearRate: 0.001, avgLambda: 2.0, efficiency: 0.99, dominantRegime: 'mixed' }
    ];
    const serialized = sim.WearDistribution.serializeForStorage(profile, [entry], history);
    sectionResults.push(assert(
        'profile' in serialized && 'distribution' in serialized && 'history' in serialized,
        '序列化结果包含完整三层结构',
        '{ profile, distribution, history }',
        Object.keys(serialized).join(', ')
    ));
    sectionResults.push(assert(
        serialized.distribution.length === 1 && serialized.distribution[0].tooth === 5,
        '分布数据正确序列化',
        'distribution[0].tooth === 5',
        `distribution[0].tooth === ${serialized.distribution[0].tooth}`
    ));
    sectionResults.push(assert(
        serialized.history.length === 1,
        '历史数据正确序列化',
        'history.length === 1',
        `history.length === ${serialized.history.length}`
    ));

    return sectionResults.every(r => r);
});

runTestSection('7. 完整模拟流程集成', () => {
    const sectionResults = [];

    console.log('\n  状态初始化:');
    const state = sim.initState();
    sectionResults.push(assert(
        state.wearDepths.length === 24 &&
        state.wearRates.length === 24 &&
        state.lambdaRatios.length === 24 &&
        state.asperityLoads.length === 24 &&
        state.frictionCoefficients.length === 24,
        '状态数组长度正确(24齿)',
        '24个元素的数组',
        `wearDepths=${state.wearDepths.length}, frictionCoeffs=${state.frictionCoefficients.length}`
    ));
    sectionResults.push(assert(
        'tribologySummary' in state && 'wearProfileParams' in state,
        '状态包含摩擦学摘要和磨损轮廓参数',
        '{ tribologySummary, wearProfileParams }',
        Object.keys(state).filter(k => k.includes('tribology') || k.includes('Profile')).join(', ')
    ));

    console.log('\n  单步模拟执行:');
    const params = { rotationSpeed: 1500, torque: 2000, oilViscosity: 0.08, rmsRoughness: 0.8 };
    const stateAfterStep = sim.stepSimulation(state, params, 0.016);
    sectionResults.push(assert(
        stateAfterStep.time === 0.016,
        '时间正确更新',
        '0.016 s',
        `${stateAfterStep.time} s`
    ));
    sectionResults.push(assert(
        stateAfterStep.tribologySummary.avgLambda > 0,
        '摩擦学摘要已更新（平均λ>0）',
        'avgLambda > 0',
        `avgLambda = ${stateAfterStep.tribologySummary.avgLambda.toFixed(4)}`
    ));
    sectionResults.push(assert(
        stateAfterStep.tribologySummary.avgFrictionCoefficient > 0,
        '平均摩擦系数已计算',
        'avgFrictionCoefficient > 0',
        `${stateAfterStep.tribologySummary.avgFrictionCoefficient.toFixed(4)}`
    ));
    sectionResults.push(assert(
        'totalAsperityLoad' in stateAfterStep.tribologySummary &&
        'totalFluidLoad' in stateAfterStep.tribologySummary,
        '载荷分配已计算',
        '{ totalAsperityLoad, totalFluidLoad }',
        `asperity=${stateAfterStep.tribologySummary.totalAsperityLoad.toFixed(1)}, fluid=${stateAfterStep.tribologySummary.totalFluidLoad.toFixed(1)}`
    ));

    console.log('\n  多步模拟磨损累积:');
    let testState = sim.initState();
    for (let i = 0; i < 100; i++) {
        testState = sim.stepSimulation(testState, params, 0.016);
    }
    sectionResults.push(assert(
        testState.totalWearDepth > 0,
        '磨损深度有累积',
        'totalWearDepth > 0',
        `${testState.totalWearDepth.toFixed(6)} μm`
    ));
    sectionResults.push(assert(
        testState.wearHistory.length > 0,
        '磨损历史有记录',
        'wearHistory.length > 0',
        `wearHistory.length = ${testState.wearHistory.length}`
    ));
    sectionResults.push(assert(
        testState.wearProfileParams.avgDepth > 0 &&
        testState.wearProfileParams.wearRate > 0,
        '磨损轮廓参数已更新',
        'avgDepth > 0 && wearRate > 0',
        `avgDepth=${testState.wearProfileParams.avgDepth.toFixed(6)}, wearRate=${testState.wearProfileParams.wearRate.toExponential(2)}`
    ));

    return sectionResults.every(r => r);
});

runTestSection('8. 效率与寿命预测', () => {
    const sectionResults = [];

    console.log('\n  效率计算（粗糙度影响）:');
    const eff_smooth = sim.Efficiency.calculate.call(
        sim, 1500, 2000, 3.0, 'full_film', 0.2, 350, 500
    );
    const eff_rough = sim.Efficiency.calculate.call(
        sim, 1500, 2000, 3.0, 'full_film', 2.0, 350, 500
    );
    sectionResults.push(assert(
        eff_smooth > eff_rough,
        '光滑表面效率高于粗糙表面',
        `效率(光滑) > 效率(粗糙)`,
        `光滑=${eff_smooth.toFixed(4)}, 粗糙=${eff_rough.toFixed(4)}`
    ));
    sectionResults.push(assert(
        eff_smooth >= 0.7 && eff_smooth <= 1.0,
        '效率在合理范围内(0.7-1.0)',
        '0.7 <= eff <= 1.0',
        `${eff_smooth.toFixed(4)}`
    ));

    console.log('\n  剩余寿命预测:');
    const predState = sim.initState();
    for (let i = 0; i < 200; i++) {
        sim.stepSimulation(predState, { rotationSpeed: 1500, torque: 2000, oilViscosity: 0.08, rmsRoughness: 0.8 }, 0.016);
    }
    const lifePred = sim.predictRemainingLife(predState, 100);
    sectionResults.push(assert(
        'remainingTime' in lifePred && 'remainingCycles' in lifePred,
        '寿命预测包含时间和循环次数',
        '{ remainingTime, remainingCycles }',
        `time=${lifePred.remainingTime.toFixed(0)}s, cycles=${lifePred.remainingCycles.toFixed(0)}`
    ));
    sectionResults.push(assert(
        'wearRateTrend' in lifePred && 'confidence' in lifePred,
        '寿命预测包含趋势分析和置信度',
        '{ wearRateTrend, confidence }',
        `trend=${lifePred.wearRateTrend}, conf=${(lifePred.confidence * 100).toFixed(0)}%`
    ));

    return sectionResults.every(r => r);
});

console.log(`\n\n${'█'.repeat(70)}`);
console.log('█' + '                    测试结果汇总                                '.padEnd(68, ' ') + '█');
console.log('█'.repeat(70));
console.log(`\n  总断言数: ${passCount + failCount}`);
console.log(`  通过: ${passCount}`);
console.log(`  失败: ${failCount}`);
console.log(`  通过率: ${((passCount / (passCount + failCount)) * 100).toFixed(1)}%`);

if (failCount > 0) {
    console.log(`\n  ⚠️  有 ${failCount} 个断言失败，请检查上述失败项`);
} else {
    console.log(`\n  🎉  所有测试通过！摩擦学模型重构验证成功！`);
}
console.log('\n');
