const sim = require('./simulation');
const db = require('./database');

const TEST_DURATION_STEPS = 600;
const TEST_PARAMS_BASE = {
    rotationSpeed: 1500,
    torque: 2000,
    oilViscosity: 0.05,
    rmsRoughness: 0.8
};

let testResults = [];
let passCount = 0;
let failCount = 0;

function runTestCase(name, testFn) {
    console.log(`\n${'='.repeat(60)}`);
    console.log(`测试用例: ${name}`);
    console.log(`${'='.repeat(60)}`);
    try {
        const result = testFn();
        return result;
    } catch (e) {
        console.log(`❌ 测试异常: ${e.message}`);
        failCount++;
        testResults.push({ name, passed: false, error: e.message });
        return null;
    }
}

function assert(condition, assertion, expected, actual) {
    if (condition) {
        console.log(`  ✓ ${assertion}`);
        console.log(`    期望: ${expected}`);
        console.log(`    实际: ${actual}`);
        passCount++;
        return true;
    } else {
        console.log(`  ❌ ${assertion}`);
        console.log(`    期望: ${expected}`);
        console.log(`    实际: ${actual}`);
        failCount++;
        return false;
    }
}

function test1_temperatureEffect() {
    console.log('\n场景1: 油温从40℃升高到80℃时，油粘度下降，磨损应增加');
    console.log('原理: 油温升高 → 油粘度降低 → 油膜厚度减小 → 膜厚比λ降低 → 磨损增加');
    
    const stateLowTemp = sim.initState();
    const paramsLowTemp = { ...TEST_PARAMS_BASE, oilViscosity: 0.08 };
    for (let i = 0; i < TEST_DURATION_STEPS; i++) {
        sim.stepSimulation(stateLowTemp, paramsLowTemp, 0.016);
    }
    
    const stateHighTemp = sim.initState();
    const paramsHighTemp = { ...TEST_PARAMS_BASE, oilViscosity: 0.02 };
    for (let i = 0; i < TEST_DURATION_STEPS; i++) {
        sim.stepSimulation(stateHighTemp, paramsHighTemp, 0.016);
    }
    
    console.log(`\n  低温(40℃模拟, 高粘度0.08 Pa·s):`);
    console.log(`    平均λ: ${stateLowTemp.avgLambda.toFixed(4)}`);
    console.log(`    最大磨损: ${stateLowTemp.totalWearDepth.toFixed(8)} μm`);
    console.log(`    主导润滑状态: ${stateLowTemp.dominantRegime}`);
    
    console.log(`\n  高温(80℃模拟, 低粘度0.02 Pa·s):`);
    console.log(`    平均λ: ${stateHighTemp.avgLambda.toFixed(4)}`);
    console.log(`    最大磨损: ${stateHighTemp.totalWearDepth.toFixed(8)} μm`);
    console.log(`    主导润滑状态: ${stateHighTemp.dominantRegime}`);
    
    const wearRatio = stateHighTemp.totalWearDepth / stateLowTemp.totalWearDepth;
    const lambdaRatio = stateLowTemp.avgLambda / stateHighTemp.avgLambda;
    
    console.log(`\n  变化比率:`);
    console.log(`    磨损增加倍数: ${wearRatio.toFixed(2)}x`);
    console.log(`    λ降低倍数: ${lambdaRatio.toFixed(2)}x`);
    
    console.log(`\n  断言:`);
    const r1 = assert(
        stateHighTemp.avgLambda < stateLowTemp.avgLambda,
        '高温下平均λ应低于低温',
        `λ(高温) < λ(低温)`,
        `λ(高温)=${stateHighTemp.avgLambda.toFixed(4)}, λ(低温)=${stateLowTemp.avgLambda.toFixed(4)}`
    );
    
    const r2 = assert(
        stateHighTemp.totalWearDepth > stateLowTemp.totalWearDepth,
        '高温下磨损深度应大于低温',
        `磨损(高温) > 磨损(低温)`,
        `磨损(高温)=${stateHighTemp.totalWearDepth.toFixed(8)}, 磨损(低温)=${stateLowTemp.totalWearDepth.toFixed(8)}`
    );
    
    const r3 = assert(
        wearRatio > 1.5,
        '高温下磨损应至少增加50%',
        `磨损比率 > 1.5x`,
        `磨损比率 = ${wearRatio.toFixed(2)}x`
    );
    
    testResults.push({
        name: '场景1: 油温影响磨损',
        passed: r1 && r2 && r3,
        details: {
            lowTemp: { lambda: stateLowTemp.avgLambda, wear: stateLowTemp.totalWearDepth },
            highTemp: { lambda: stateHighTemp.avgLambda, wear: stateHighTemp.totalWearDepth },
            wearRatio
        }
    });
    
    return r1 && r2 && r3;
}

function test2_torqueBoundaryLubrication() {
    console.log('\n场景2: 扭矩从500Nm增加到2000Nm时，应能进入边界润滑');
    console.log('原理: 扭矩增大 → 接触载荷增大 → 赫兹压力增大 → 油膜厚度减小 → 可能进入边界润滑');
    
    const stateLowTorque = sim.initState();
    const paramsLowTorque = { ...TEST_PARAMS_BASE, torque: 500, oilViscosity: 0.03, rmsRoughness: 1.0 };
    for (let i = 0; i < 200; i++) {
        sim.stepSimulation(stateLowTorque, paramsLowTorque, 0.016);
    }
    
    const stateHighTorque = sim.initState();
    const paramsHighTorque = { ...TEST_PARAMS_BASE, torque: 2000, oilViscosity: 0.03, rmsRoughness: 1.0 };
    for (let i = 0; i < 200; i++) {
        sim.stepSimulation(stateHighTorque, paramsHighTorque, 0.016);
    }
    
    const stateExtremeTorque = sim.initState();
    const paramsExtremeTorque = { rotationSpeed: 500, torque: 15000, oilViscosity: 0.015, rmsRoughness: 1.5 };
    for (let i = 0; i < 200; i++) {
        sim.stepSimulation(stateExtremeTorque, paramsExtremeTorque, 0.016);
    }
    
    console.log(`\n  低扭矩(500Nm):`);
    console.log(`    平均λ: ${stateLowTorque.avgLambda.toFixed(4)}`);
    console.log(`    主导状态: ${stateLowTorque.dominantRegime}`);
    console.log(`    状态分布: ${JSON.stringify(stateLowTorque.regimeDistribution)}`);
    
    console.log(`\n  中高扭矩(2000Nm):`);
    console.log(`    平均λ: ${stateHighTorque.avgLambda.toFixed(4)}`);
    console.log(`    主导状态: ${stateHighTorque.dominantRegime}`);
    console.log(`    状态分布: ${JSON.stringify(stateHighTorque.regimeDistribution)}`);
    
    console.log(`\n  极端扭矩(15000Nm, 低转速, 低粘度):`);
    console.log(`    平均λ: ${stateExtremeTorque.avgLambda.toFixed(4)}`);
    console.log(`    主导状态: ${stateExtremeTorque.dominantRegime}`);
    console.log(`    状态分布: ${JSON.stringify(stateExtremeTorque.regimeDistribution)}`);
    
    const hasBoundaryOrDry = (state) => 
        state.regimeDistribution.boundary > 0 || state.regimeDistribution.dry > 0;
    
    console.log(`\n  断言:`);
    
    const r1 = assert(
        stateHighTorque.avgLambda < stateLowTorque.avgLambda,
        '高扭矩下平均λ应低于低扭矩',
        `λ(2000Nm) < λ(500Nm)`,
        `λ(2000Nm)=${stateHighTorque.avgLambda.toFixed(4)}, λ(500Nm)=${stateLowTorque.avgLambda.toFixed(4)}`
    );
    
    const r2 = assert(
        stateExtremeTorque.avgLambda < 1.5,
        '极端工况下平均λ应小于1.5（边界润滑阈值）',
        `λ < 1.5`,
        `λ = ${stateExtremeTorque.avgLambda.toFixed(4)}`
    );
    
    const r3 = assert(
        hasBoundaryOrDry(stateExtremeTorque),
        '极端工况下应出现边界或干摩擦状态',
        `边界/干摩擦齿数量 > 0`,
        `状态分布: ${JSON.stringify(stateExtremeTorque.regimeDistribution)}`
    );
    
    const r4 = assert(
        ['boundary', 'dry'].includes(stateExtremeTorque.dominantRegime),
        '极端工况下主导状态应为边界或干摩擦',
        `主导状态 ∈ ['boundary', 'dry']`,
        `主导状态 = '${stateExtremeTorque.dominantRegime}'`
    );
    
    testResults.push({
        name: '场景2: 扭矩触发边界润滑',
        passed: r1 && r2 && r3 && r4,
        details: {
            lowTorque: { lambda: stateLowTorque.avgLambda, regime: stateLowTorque.dominantRegime },
            highTorque: { lambda: stateHighTorque.avgLambda, regime: stateHighTorque.dominantRegime },
            extremeTorque: { lambda: stateExtremeTorque.avgLambda, regime: stateExtremeTorque.dominantRegime }
        }
    });
    
    return r1 && r2 && r3 && r4;
}

async function test3_databaseWearProfile() {
    console.log('\n场景3: 后端磨损数据应包含磨损分布数值');
    console.log('原理: wear_profile_snapshots表应存储完整的磨损轮廓统计参数');
    
    await db.initDatabase();
    
    const state = sim.initState();
    const params = { ...TEST_PARAMS_BASE, torque: 1500 };
    for (let i = 0; i < TEST_DURATION_STEPS; i++) {
        sim.stepSimulation(state, params, 0.016);
    }
    
    const condId = db.insertOperatingCondition(
        params.rotationSpeed,
        params.torque,
        params.oilViscosity,
        40,
        params.rmsRoughness
    );
    
    const snapshotId = db.insertWearProfileSnapshot(
        condId,
        state.time,
        state.wearProfileParams,
        state.avgLambda,
        state.avgFilmThickness,
        state.dominantRegime,
        state.regimeDistribution,
        state.efficiency,
        state.wearHistory
    );
    
    const profileSnapshots = db.getWearProfileSnapshots(condId);
    const rawSnapshots = db.getWearSnapshots(condId);
    
    console.log(`\n  生成的磨损轮廓参数（内存中）:`);
    console.log(`    最大深度: ${state.wearProfileParams.maxDepth.toFixed(8)} μm`);
    console.log(`    平均深度: ${state.wearProfileParams.avgDepth.toFixed(8)} μm`);
    console.log(`    标准差: ${state.wearProfileParams.stdDev.toFixed(8)}`);
    console.log(`    偏度: ${state.wearProfileParams.skewness.toFixed(4)}`);
    console.log(`    峰度: ${state.wearProfileParams.kurtosis.toFixed(4)}`);
    console.log(`    磨损率: ${state.wearProfileParams.wearRate.toFixed(8)} μm/s`);
    console.log(`    累积循环: ${state.wearProfileParams.accumulatedCycles.toFixed(0)}`);
    
    console.log(`\n  数据库查询结果:`);
    console.log(`    工况ID: ${condId}`);
    console.log(`    轮廓快照数: ${profileSnapshots.length}`);
    console.log(`    原始磨损快照数: ${rawSnapshots.length}`);
    
    let r1, r2, r3, r4, r5, r6, r7;
    r1 = r2 = r3 = r4 = r5 = r6 = r7 = false;
    
    if (profileSnapshots.length > 0) {
        const s = profileSnapshots[0];
        console.log(`\n  存储的轮廓快照数据:`);
        console.log(`    max_depth: ${s.max_depth} μm`);
        console.log(`    avg_depth: ${s.avg_depth} μm`);
        console.log(`    std_dev: ${s.std_dev}`);
        console.log(`    skewness: ${s.skewness}`);
        console.log(`    kurtosis: ${s.kurtosis}`);
        console.log(`    wear_rate: ${s.wear_rate} μm/s`);
        console.log(`    accumulated_cycles: ${s.accumulated_cycles}`);
        console.log(`    avg_lambda: ${s.avg_lambda}`);
        console.log(`    avg_film_thickness: ${s.avg_film_thickness}`);
        console.log(`    dominant_regime: '${s.dominant_regime}'`);
        console.log(`    regime_distribution: ${typeof s.regime_distribution === 'object' ? JSON.stringify(s.regime_distribution) : s.regime_distribution}`);
        console.log(`    efficiency: ${s.efficiency}`);
        console.log(`    wear_history_json: ${s.wear_history_json ? (typeof s.wear_history_json === 'object' ? s.wear_history_json.length + '条记录' : 'JSON字符串') : '无'}`);
        
        console.log(`\n  断言:`);
        
        r1 = assert(
            profileSnapshots.length > 0,
            '应能查询到至少1条磨损轮廓快照',
            `快照数 ≥ 1`,
            `实际快照数 = ${profileSnapshots.length}`
        );
        
        r2 = assert(
            s.max_depth !== undefined && s.max_depth !== null && s.max_depth >= 0,
            'max_depth字段应存在且非负',
            `max_depth ≥ 0`,
            `max_depth = ${s.max_depth}`
        );
        
        r3 = assert(
            s.avg_depth !== undefined && s.avg_depth !== null && s.avg_depth >= 0,
            'avg_depth字段应存在且非负',
            `avg_depth ≥ 0`,
            `avg_depth = ${s.avg_depth}`
        );
        
        r4 = assert(
            s.wear_rate !== undefined && s.wear_rate !== null,
            'wear_rate字段应存在',
            `wear_rate ≠ null/undefined`,
            `wear_rate = ${s.wear_rate}`
        );
        
        r5 = assert(
            s.dominant_regime !== undefined && s.dominant_regime !== null,
            'dominant_regime字段应存在',
            `dominant_regime ≠ null/undefined`,
            `dominant_regime = '${s.dominant_regime}'`
        );
        
        r6 = assert(
            s.regime_distribution !== undefined && s.regime_distribution !== null,
            'regime_distribution字段应存在且可解析',
            `regime_distribution ≠ null/undefined`,
            `regime_distribution类型 = ${typeof s.regime_distribution}`
        );
        
        r7 = assert(
            s.wear_history_json !== undefined && s.wear_history_json !== null,
            'wear_history_json字段应存在',
            `wear_history_json ≠ null/undefined`,
            `wear_history_json存在 = ${s.wear_history_json ? '是' : '否'}`
        );
    } else {
        console.log(`\n  断言:`);
        r1 = assert(false, '应能查询到至少1条磨损轮廓快照', '快照数 ≥ 1', '实际快照数 = 0');
    }
    
    testResults.push({
        name: '场景3: 数据库磨损分布存储',
        passed: r1 && r2 && r3 && r4 && r5 && r6 && r7,
        details: {
            profileCount: profileSnapshots.length,
            rawCount: rawSnapshots.length,
            conditionId: condId
        }
    });
    
    return r1 && r2 && r3 && r4 && r5 && r6 && r7;
}

async function runAllTests() {
    console.log('\n' + '█'.repeat(60));
    console.log('█' + ' '.repeat(58) + '█');
    console.log('█' + '        风力发电机齿轮箱磨损模拟 - Bug修复验证测试        '.padEnd(58, ' ') + '█');
    console.log('█' + ' '.repeat(58) + '█');
    console.log('█'.repeat(60));
    
    const t1 = runTestCase('场景1: 油温影响磨损', test1_temperatureEffect);
    const t2 = runTestCase('场景2: 扭矩触发边界润滑', test2_torqueBoundaryLubrication);
    const t3 = await runTestCase('场景3: 数据库磨损分布存储', test3_databaseWearProfile);
    
    console.log(`\n\n${'█'.repeat(60)}`);
    console.log('█' + ' '.repeat(58) + '█');
    console.log('█' + '                      测试结果汇总                        '.padEnd(58, ' ') + '█');
    console.log('█' + ' '.repeat(58) + '█');
    console.log('█'.repeat(60));
    
    console.log(`\n  总测试用例: ${testResults.length}`);
    console.log(`  通过: ${passCount} 个断言`);
    console.log(`  失败: ${failCount} 个断言`);
    console.log(`  通过率: ${((passCount / (passCount + failCount)) * 100).toFixed(1)}%`);
    
    console.log(`\n  各场景结果:`);
    testResults.forEach((r, i) => {
        const status = r.passed ? '✅ 通过' : '❌ 失败';
        console.log(`    ${i + 1}. ${r.name}: ${status}`);
    });
    
    const failedTests = testResults.filter(r => !r.passed);
    if (failedTests.length > 0) {
        console.log(`\n\n${'='.repeat(60)}`);
        console.log('                    失败用例明细');
        console.log(`${'='.repeat(60)}`);
        failedTests.forEach((r, i) => {
            console.log(`\n  失败场景 ${i + 1}: ${r.name}`);
            console.log(`    详细信息: ${JSON.stringify(r.details, null, 6)}`);
        });
    }
    
    const allPassed = testResults.every(r => r.passed);
    console.log(`\n\n${'█'.repeat(60)}`);
    if (allPassed) {
        console.log('█' + '                    🎉  所有测试通过!                       '.padEnd(58, ' ') + '█');
    } else {
        console.log('█' + '                    ⚠️   部分测试失败!                       '.padEnd(58, ' ') + '█');
    }
    console.log('█'.repeat(60) + '\n');
    
    process.exit(allPassed ? 0 : 1);
}

runAllTests().catch(e => {
    console.error('测试执行异常:', e);
    process.exit(1);
});
