---
title: XCPC 数学
tags: [XCPC, 待核对]
---

# XCPC 数学

[[XCPC 训练|训练目录]] · [[公平组合游戏]]

## A. 还原符号

[CDOJ · M01](https://cdoj.site/d/training_2026/p/M01)

### 题目大意

给定 $n$ 阶方阵 $A$ 和 $|\det(A)|$ ，判断 $\det(A)$ 的符号

多测 $1\le T\le100$ ， $1\le n\le100$ ， $A$ 中元素 $A_{ij}$ 满足 $|A_{ij}|\le10^9$

$|\det(A)|$ 可以很大

### 题解

$n$ 不是很大，可以直接用 $\mathcal{O}(n^3)$ 的高斯消元

但是运算过程中 $\det(A)$ 几乎是必爆 `long long` 吧，所以不能硬算

设输入给出的绝对值为 $D$。若 $D=0$，行列式为零。否则取奇素数 $p$ 使 $D\bmod p\ne0$，在模 $p$ 的域上消元，计入换行引起的符号变化。此时 $D$ 和 $-D$ 的余数不同，与计算出的行列式比较即可确定符号。若所选素数整除 $D$，须更换素数。

$D$ 可能超过机器整数的范围。用十进制字符串读入，逐位计算余数，即可比较而无需先存下整个数。

## G. 拉格朗日插值模板题

[CDOJ · M07](https://cdoj.site/d/training_2026/p/M07)

### 题目大意

给定 $n$ 个点 $(x_i,y_i)$ 和 $k$ ，当横坐标在模域内两两不同时，这 $n$ 个点唯一确定一个次数至多为 $n-1$ 的多项式 $f(x)$ ，求 $f(k) \bmod{998244353}$

$1\le n\le2\times10^3$ ， $1\le x_i,y_i,k<998244353$

### 题解

RT，拉格朗日插值

$f(x)$ 的表达式可以直接由这 $n$ 个点给出： $f(x) = \sum_{i = 1}^{n} y_{i} \cdot \underset{j \neq i}{\prod} \dfrac{x - x_{j}}{x_{i} - x_{j}}$

所求即为 $\sum_{i = 1}^{n} y_{i} \cdot \underset{j \neq i}{\prod} \dfrac{k - x_{j}}{x_{i} - x_{j}}$

$n$ 不大，朴素的 $\mathcal{O}(n^2)$ 能过，只需要注意处理分母的逆元

$998244353$ 为质数，对于质数 $M$ ，由费马小定理 $a^{-1}\equiv a^{M-2}\pmod{M}$

用快速幂求逆元即可，也就是增加了 $\log 998244351$ 的常数

这道题似乎中间很多地方爆 `int` 甚至爆 `long long` ，不过多取模几次就行了

## N. 奥日与风袭废墟

[CDOJ · M14](https://cdoj.site/d/training_2026/p/M14)

### 题目大意

给定 $n$ ，求 $1\sim n$ 所有数的 $\varphi,\mu,\sigma_0,\sigma_1,(\mu\cdot\varphi)*\sigma_1$ ，即欧拉函数，莫比乌斯函数，约数个数，约数和以及一个 $f(n)=\sum_{i|n}\mu(i)\varphi(i)\sigma_1(\frac{n}{i})$

$n=500000$ ~~（真就是一个测试点~~

### 题解

前面四个函数都有[筛法](https://oi-wiki.org/math/number-theory/sieve/)的板子，但是这个 $f$ 。。。

首先就是， $f$ 是 $\mu\cdot\varphi$ 与 $\sigma_1$ 的迪利克雷卷积，两者都是积性函数，所以 $f$ 也是积性函数

由于 $f(p^{\alpha})=\sigma_1(p^{\alpha-1})+1$ ，$\sigma_1(p^{\alpha-1})$ 在求约数和时已经记录，又有

这里用到积性函数的线性筛。先求素数幂处的函数值，再利用互素分解组合其余值。[积性函数](https://oi-wiki.org/math/number-theory/basic/)

于是 $f$ 也可以线性筛出，总时间复杂度 $\mathcal{O}(n)$

## W. Faker vs Bin

[CDOJ · M23](https://cdoj.site/d/training_2026/p/M23)

### 题目大意

一堆 $n$ 个石子，两个人轮流取，每次可取 $1,2,k$ 个，取到最后一个胜利

都采取最优策略，给定 $n,k$ 问胜者是先手还是后手

多测，$1\le T\le10^5$ ， $0\le n\le 10^9$ ， $1\le k \le 10^9$

### 题解

数学题

先考虑每次只能取 $1,2$ 的问题（比如 $k=1,2$ ），即是 [Bachet 游戏](https://oi-wiki.org/math/game-theory/impartial-game/#bachet-游戏)

$n\equiv 0\pmod{3}$ 为必败态

如果 $k\not\equiv 0\pmod{3}$ ，那么取 $k$ 的操作和取 $1/2$ 是等价的，不会影响胜负状态，所以 $n\equiv 0\pmod{3}$ 为先手必败态

如果 $k\equiv 0\pmod{3}$ ， $n\equiv 0\pmod{3}$ 为必败态就不一定成立了

实际上周期变成 $k+1$ ，记 $r=n\bmod{k+1}$ ， $r\equiv 0\pmod{3}$ 为必败态，不过当 $r=k$ 时可以通过直接取 $k$ 操作将目前状态转化成必败态，因此 $r=k$ 却是必胜态

按照以上分析分类讨论，对每组 $(n,k)$ 都是 $\mathcal{O}(1)$ 的判断

注意 `!` 运算比 `%` 优先

![[数学与算法#组合游戏|专题导航]]
