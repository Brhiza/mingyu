import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { calculateShadbala } from '../src/systems/vedic/shadbala';
import { loadStaticDataset } from '../src/systems/static-data-loader';
import type { StaticDatasetLoader, StaticDatasetName } from '../src/static-data';

const LEGACY_ZHANG_CHUN_TOKEN = "mingyu:v2:d1:7X1JbyNJluZfEXgdVSGkiOpBBNCnnpo5TaOAasxhGoWGMkKZoS6FIkahyMqsQgJOcXPulMR9EUWJmxaSTpGinM7FD5mFOvS_iHBb_KS_MPXMnBRJUQopl0ZktgGCYDS3ze29Z8_s-9zM_mL7cnXz7drrDdsz2_KvH_36kW3R9mp16-XrF7Zntucv1zZW367-amPl1drGF7ZF2_N3m5urG1v_svZqFdI_Wv6HXz36h18t_eZfHj159ujRs0eP_q9t0fZiZWvF9uwvtrWNN--2IPD23ebGCsuB-ge2RdsXqxurmytba683_unlyubK863VTdszG06Wpp797vXbtS3esM_XNt9u2RZt62uv1rZsz5YffbNo-2xtc-vlP73e2Fr9asv2bOPd-vqi7c3m6uerm6sbz1dZtVsrn62v2p796x8Wbc9fb7xgpa2s84i3r99tQjIbzp7ggAfV07ZvFm3vNla-XFlbh3y_Y2Vtrr4Yt_GtlXN1ffX51ky8Dasu26INpxq2RRsdHP-9G4xuGWLsuxDW639_N7KzDzHaCcRoMvu_A-llSIOVNsvlty3akMsO6Z0diOlBv2BJgvg6xKOk17ZoMwcR-J_oQQlVeIoLUCb11SBvCOJRq8raAO3B7SZ72mLxCsQc9Nn_Lsu7zcIqS3nCUjZZ_B57LweL77GYKHvKWtVm_1OszS3Wku0GS-NmpSVYS85tIIGVjRdrL1a2VqG7_mL7_N36-j-PlQInS7wDv1j7cnXDih9HrmysrH_9du3tXF2CDJOJn79c2eRVQGic7u3aqzfra5-vrb4YR21trlzrhA31L2yLtj-ubHzx1drvtzZf_xEaurS0aINUz60k0Bd_evcVGMMzG7Gf2hZtb9Y2vl6DFvz55Xd2ZiTXVY3L-e9TtU0V_3Zr893zrXeb7JUuyyjcGjfj_7xef8dfteEyM25D9V-3cPW5ZRuov4dqCdMBgn7--tUriNzafLe6aHux-vnaxto4mXTVD6BmjAXSqH-A-tIHaRv1D0imftWXrwb2q36I5OyoWCHZPsllrvqZq8H2VT-EfMdmTMf5iKFpJO1ERwry6aSivJeyhqrxeFbgwXspd9X38mJxOftB2jb34JFVkb1BentocPxB2ibauaEOSabOn171MyjmRloC9SVDTbMWSuNH2O8l7cpVP03alXFpyJexnnqPUbECb1dUWSANgXHe6JBoF1f9AE4cYH8S5_JX_bTRjVvlpI-uU8ZTJOKGcrSo6TrjvUQGCeupw4cdHSjHFUB6ij_Fjg4qNnHohKchWT8kyGasp9lRC5N5FAle9QOGFkBBO3KdorpudP2GKvEEpidMG0FomApvTTT1g7RtqF4opBBAtQg01QM9jJJt9qjIOnzP6roKBP4-Gqy9_f3IPkAHvlkcWwEfXaesgEdNWwGPm7GCp5NGgBOlSSMwPTuTRvD85V9PN-bbwNP5NvB02gQM1Tep52MToEOFmYBvjgngROk-JgB9222TtJOcnUG4dnTVT-NkiQVk5M6ikBvXjnBWpp6WoXpxVubKjJMl6tu2At5zHsCp-FVfhuzFY5J2mskWcnlBeeI9IndwI0jSTmw_xg7XuBDUbE5mYT8DqNmk3nNU3jZ7GZ4dlT2o1IJ2Zr24kRlnJxX_2E55s9FugFT8rP2WqYIr67ZZyzNXAwePscy220bndqiivP1eysIrJEu4doQaAWa2mauB00qv1lBmgMJFo3cEzejHUbdtDPZQ-Nzolq_6AfPcjjIDknZ-kHy8YR8kP6ilVsatDLQh5EbhcyzHeYDuJIxBllXhuuqHePnQJPbUUH0k7TRUyVBPcKJj9I74K1_1M4ZaxFKFZFTc3Ib-PDvnxgWvrzugWyQJJ0uW9UXzOKsx86-grIIy--NH8wzk85X1t1MWwtzHtIWwqBkLYXGzfmJ5ykSUi0kT4Y59bCL_77vT29wE-IMf5CcuW7cbidK-j5FgpQ1ic3WMXhx3zo3B3gfJjpWoMdgjWgN5JFMK42QIhrnzAs568eUlzm0z-WVpSYcxTg2Bel343ks5klFRowsCU11YgZELAi2vFbiwXyv00ImHMshYabN4S00NVaLbBUisukZqyhQ9UcGJDg54aDuPs14UCTLNCBhqkG43DDWEcw7avkCRAL6wo4iMmwXmuk5BOYqnllGpLjyUeYAcVqyYbMIKxBUeMN0eCGRlkhqYRyGsuiytqnvNXIpXShxl0Dz3JX-KPE4egOyJcyuQS1klXxZ4AHUHPECVCoxBdTsr0NJ-FIwRrWGoQZzb5n2Iok0rfaAzci0hkhqAOJIhnFKsri6lrYpS41fYtQJSGsaguIecHqDmNj4r8PTjDjG0-sj2JLLdhVeLwTsij4SUAS_fTBU_SNt02zF-R-TVrRrbVu-hSMYYwkvx9DCgRDJUO6XDLmiLdm7ohfGb4libu16cL5knAV4LibitMvMlS0bbXauRPcvz0UaZ9Nwk1aN1692RO2A1IBizutF1hmGIDKCeF7ftVrLeSAFqR1b6etKqpXdstaptRx6YNhGtMc6I23YrmQyyQ24FwiEvjwdffppkiQPmaRIpaZJ28jBICsKsA0_HddUtuWSsnsR7wdE7-q3eO01SSSeZ9rXSgqrDI1DIUS3oSGHxVhracF_15XG9tGJnMSPVKp6gbourrtFtWn3SbY0s1FIbtBsYKQMM2TibM3pHbCqTZi0cd90pqSRR-Pxjo-0fYJj80__aXHvBJvNbaysb1uAJk_jlR4u2F2u2Z8tLi7Y_razZni09XrT9-TUMoo-Xv1m0fbG59uJ_rG6ufcnWh3yS_8fVr23PeEGLttHKoHjMlzav36xurmxAXf-6tLS4BLW_W2cpgjFU2SNnURLtId-BocLy6cuV9XervDmrX73ZXH1rLYuXlhb-28LSwj8uLC3bwF_wKqHF4xoNTZtX49OJGit7WAnj7CmqJQw1hCJBGI3LcVRL8GbAUOk7uG4GdMbNZjxd-MeF5UcTzXixNvHeWeVGK54uLi1PtIJVC7PHW6tdmqn2Kbz8MlS7NFEtiGeiv-M333663nCcdwAqxo1hZdwB_CdvCRgoEwv4n2AMnkaCMCsYVoxeCfxAoWQMghOCejzbQ6OmLj2eaCpToHFbsdSbK6np5lb2oH2uqumo4qb31s56PFdVxj32eNkGGv_FtLr_xbbx7hVXs-spQhbc8uZrVjspxakOa_v11S9X2brTAzjAm9erryBpKGloMVjMtAAF4PCHDTvDSE_QuBP1m-BEA6fYl8QxMGNU7xjaOeknadz5QbKjWpGc-iF_uA0Dbq2IYwqsRTQNqarRK-F8FPWbRtePfBnsd1HdY3qCLAEsbpAvA0NGL4R0B5UCqK8ZqmZ02bon5jLUmilFUTGNA6cwEOgOpCcMVcI7HiSnkDeIfHmkDFDfwYaeKE7uocwB1T3I16JSAAfzVDtlbc6anjDyZagUoIUANLueRVIeFePIZ7l5SCPto75G_Gd4d4ePOH9c_fpPrzehu228Mxbgff1nC7xHFmCqoCfM9NDoqwD4sHHHkghY3MykzZKIofZmJFKsTAkFNf2G6qeJMF8OWUIxc_uGmiYHbapHYB59rNFUmgvFUD2G5gfXLkc-SHZiH5rpoekJmp7gjFDADUfzqJg2pUP-EoYagowX0OdUAbmgZoFeXMJ_9QwitVOkOwy9SeLnMC_O19DOAGpJuFC_CYGDNm0fGl0_bRZgzp7o0Ird0EK4Bn7dzO3jxAGtHFHJBc7P2TELPVCMfTuptpC9BLpR0VFdxnIEVEL2ID2AfTGc1ZB7l-ogIBzvUsfA0HPI1YH21Ds3BMQ7ZoF3ywLvgoXJjgEBgT8YyWfpNotB3uBN-US8E0aTDOGsDE6seDxhNBOxIB__GVhGzoGqdst0XF7zKGRm7Tgrf5DshuqhzQJO1oizM2s6rkuzHDcP3dCpF-Dxt1ZfwQjzanVja4FVlAAFz3qRu4XjNW4u1DGgnhNy6jcTVSxfwkxbjeCzgqH66HAIfd-TDe0UxiL5GMTeT3BMAUUbqNRCtQgaJngzuKxAUSt2sKe-BtU1wpBL00hGNTS2Oq1nuYnjixCS0zdlwvpggXfCAn8lEBJvAgoHcLQDYmHueTSSPb4Bio3l0viYXEo4USLegqF2J-SS0kisRDsuMizCxCaYRrWyJZHiMb3wU69GHaDRMNJ4g6iYpl5tRiI4q-FYGMWdvLcNtW1oflBJLUS0S6PbNNQaibiRR0PFNumdcInAEKhq0M9eCUlpZo4ZHPdQr_ZBslPFT2IlCAyPsTdI0m4QaLhBK9usihqssYMtWrHDekSOcElhb5BN4Vy4EUbFJmteiHpOaDsPM0NmW0g_QKE0vghZQ2m8i1xB7M8gPXBDRrx7FrA3SL3agiml6XC4gBoB2r4A0fAJkyWbx7d6GRQJzchmUjConjOPz0zPjrkfvBaMMSyhrgqdns2Al3GCP8eOA9wajMSTRsMEbV-AAMIR7I-Czg0l-MtWeXpDrdHQJSiuHEG-PF_pWfW5grxKtp5pYK9u9OIwBjJnBAqdHNLhEHQi4uU1zojctHuIt4vkU1Qa8LGLlMM4V6KeE1SMcxmbhR6oRdCLs5rRTxta2Sz0sCPLuj5D_SWkJ7H9mDoCRpfZjJzCuRIaJpB-ikI9NEwY3TzST28IhnfPAn_9Bettu35SDtu--WbR9nZl4zk3m-evX332mgsElrtMLDA5-Dfmjmz08JRE8zbmnf4NBkAb_3nDikZiYZgZyag0CMscXiTJqCQKvcu72Sxopn0buvCgi_IaDOQZjQknYcZ0KKHrp8FTGOW0MggnlaZDmXc8dGQ5jFsD0rswY7DQs41f57dfrr0YES7zXuuNxeLw2frsBH1iyr21srZuewYTqvVVGDTH-rr61Zv1lY2VEY7Nsi4tQ9OVIY4py6i5Dwlhwjc7G5-YSvPiH00Vz1z8dPE86_KjcfGPoHilPVn8eJo9MWXmxS99tPUs6_LSuPilUeth8rm6PrGwWV_9fGuyqzbXvni5Nflyo-STCjPvZbDSZhMIKGfUUVbh12VZhY9fbaLwj5bM8oxf4p01Y_Jib9AY5vBZASb_rHamXBoP8FwwR2T9APN8LcA7g3laL8pkUHOf2LlKRpGrhpr7KJtnTx0AoTf3Tc8O_OzmzEyHy8nSzTcj8u63XBxvb7CAv5ufwhLf_17Zev5y9Wau3954_M2IEFx7vTFpC29uow-_N_n5-cqXrzeBmbQaMVvwRDP_551JvwENuMm_Mepyln9jkffl31hiwb8J_k3wb4J_E_yb4N8exr8x9zFtISxqxkJY3N3827SJWBPRkYn8-98it_Jvy7f4ieX_NCMhoQY6dIBCH4WYQqdxqmEpfapBPW0eIN5jK6ayzQNYiV5rJ8syqZSkF8YXIdK10-ARCSm0WWDoQh50xdXGCc3S8lQDXzZHA64LuWHgJr4OC7CWNAs8GXJfwJjYbeNUw9KVwTHOspVb7Ay7Yjy90VOsYl2xMT3CXEXFKrAQuOrLX31b2_jimpyojMbVcBFFAu-lLBo0mY0E0KDJR2PBLgh2QbALgl0Q7IJgFwS7INgFwS4IdkGwC4JdEOyCYBcEu_DJsQt8i9MMu8Aj78ku8MSCXRDsgmAXBLsg2AXBLjyIXeDuY8pCeNS0hfC4O9kFKgfuMJG3L_96-sPIhdvcBM6e3OomqBy4l5uwHETA6KuoCRA9lXdRE5B5Ku-SmIsH-JgJgeDlVV_-93d_C21woVF515S2rYdMRCDGXgjVuzCN7-9h1yEvldw1egm4XsD1Aq4XcL2A6wVcL-B6AdcLuF7A9QKuF3C9gOsFXC_g-k8Arufnks3A9TxyZX1rdXNjZWv1929W19fXNr5gx5_xbGaGHfV1T0SflycQfYHoC0RfIPoC0ReI_oMQfe4-piyER01bCPikjyD6hha447yur7_VbrGQJz9stwCWA8xEanNMxMxUbzGRt6yaf369xdDBumQM9mBc13beSznk6huDLK1KtAF2cx2_GzC0HaxEeaSZOecahLNnMCXjAGc4jmMKDnjHCZaWLSA2lEe1xLgwQ9WekGiPy2fKYGmjTRvsK_1-DMc9MDxqmqHtGFrZ0ACTQ7UIzii0keA_2aMdsOUyLN0ArNJT-OASFKAfI9EqjntQuITlOFVk2sjhBIzntFAlRY309nAuj-U4nEHmlUjWTmKl6_Ok4h5alZDvmI3SARQuAboeLoEmh0s4e2o6BiRaZS3coYrd6Pox9Egenduhp9J1kofVE8lJtK6AknfzvM1QuNKGA9FUHwp6TLsHuS-RJ0ftaVhbDetICfNTzEj4wFpwZQ5BvbNVcqwBJnqUxBd1YEkKTCoXdj5VhZbsqmZ2n0bTVkUj0-Z9j4IJkrUzybFmu_SrvjyORx7N0Cpg_vZT9sjLyySO_NxkZjnFHnkFOyPYGcHOCHZGsDOCnRHsjGBnBDsj2BnBzgh2RrAzgp0R7MynyM7we2Fm2BkeeU_qhScW1IugXgT1IqgXQb0I6uVB1At3H1MWwqOmLYTH3Um9EPvZHSay-W3hFgv5oSc1jW5Kmce9EPvpvdwEXGwCax8YbJ0dFCmz0SZInB0eYFCoxn-ybRLwk-citSjSYMFl6AVUl3kJRGsBUj9KRqWA6fGwSBAxcXZoQ7vqy7SusoCVlzY0WpXGajBiUAIjTiWNBnu8DayRISsgp6z0jE0B5KoSpI0aP0Vq5de0UEXuFqqn2flPXeL0jq0BNQowNXTqOOulVYk4O9wmPoNMuBHF_jzPRKsSQMHy2XXW8jYsuF0duq3R7dwoq3eklFVYbTeCSBle8zy-DpbY1RvJIX8NpA94wDxKmkfJcf-OD4siHsd7KSdoDUFrCFpD0BqC1hC0hqA1BK0haA1BawhaQ9AagtYQtIagNT5FWoNfcT97AwWLvGvTCfZcPmDTCS9PMB-C-RDMh2A-BPMhmI-HXVLB3Me0hbCoGQvxXN60EJgETvgJ3XnHppOX774trD3MTTy9p5sINm61EUDL7nNHvJRDOhstHS0WSGNJQvqF1dWJCg8Y3QIPoDCAOqTvwpI1lKGAiybCPCN1hBiq78CSZJ71-U_qUCHjUR3pCV4I2RnicIHsZK1avEFDDZp2j0VjOFTkDfICsY9dku5rwoJPkkyPdYc1IFJqDTuhXl7duCK2jDsy1NpVX_7zy2_P2WUUhuq30kg6lXRAp8btr3uxL21Vl49akYNdFNmBAXygm6mgWQA1AyOSJBwLmCkn1bPsaQz7YSkJV9V7Wlf9_Hsp9wOoiqcWFgKLAL7yfvJIUBXfk6pYfvQgquLpHKpi-RFU-_RhVMVUvT8FVXGDVVkaN3Xp4VTFVHPvSVU8uUVGVjOePBJUhaAqBFXxY1EVT2-Tz8epipQGPdX145gyBYlDbD9JKhJJO2n7EFRejqBixVAtQfE0yNVHLqASeBpDVVAofQMb96KSB5y4VmY7OP0UrowKzIXHOUo6NppriJtVDabDuYFuh3rAMtCRgrNgeUgJWwA4mxMCzpoOgyTBFmF3Jm2fAKoqp3Byj0TzZm7fTAPrMUVtZNpmoWcmz5GcxkqU6h6SyYyJDJIv0U4LwN26PA8np4p_gffDwrizFpAONc-yGHexSx9lMQS79KOyS1MUxpNbx7qbFEbQNyUYU5JQ3TtrSzwWBvmIF-xEz4DPl1PI05k0JJoagG5JATS85ApNKspNNwTf4TjctOE21NDYkIizw3WaDzUwCuncj0g4UeYjD5JTtF2yPAg0Sea-gw9clh-BdrpHwxdwE3S7AXTR8BJfhLA3CMmUHXqh4OAlGjo5W4HCDRjNui1UZ1KJlJGc4oMzvqjjc6-ZHqL6TfGMG7LAm42Te7RdWrB69U4Kg4nlTgoDRQIfpTAMvQkq1_MjF5tjHTpgh3fdi1us471BLOVwLIyDlyCWYpz0k8agBSmjDQCjM9CpuL_NVRH7j1E9zZBlP6rLSFaQFrsvecEXhP8FyIuno-Kffqx4i7x4Oi7-6aj4T5e84Fo3r2SY2LMMKBKYfA_BX_xM-QumsbP8BYu8LznBEgtyQpATgpwQ5IQgJwQ58TBygrmPaQvh0-JpC2FxMxbyZMpCWIrbuIm3L9_9LfKgE7Ge3HAS7CCmeX7C2pcx10iU9j2NhFSCAMqAotsh4Kl9kOymFMbJEMigc24M9kAGSptU4SArmG732iTfIse69bPlBHpBGp3EdN7CF2wXQtPL50i4m-QBeNrMQ4JuHF9cgiFJaVJReDlI27MC8vEooGD1gK2mZBTv4VzB6HWwHCHuPBte_XDvttI0-mmzoMGatB5gib1W9nCDDgZUzgMvcelHzSbuWE0yhjnUbKLt4HXDOue4abfe9AxoCnRYvX4a8JgpJ_IdMDinC-dtyXHzMAfLmrQTRzvIVYJjqtptngWQaxag26XJQnA7wTS7gGMKpNdTtHCEs0HcTlDdAwagtA3N_eNcB8I-9YQF4G9Gi_TlJ4Lt-J5sx5OHkB03NjsAdP9kdq_DPbiOJz8x1fGbOUwHtPM3D-c5njyc5lh-chvNAW1YfiJYDsFyCJbjR2I57vrw_6MbMsSH_z_2h_-TbMZvJiSDsvkHkBmGFoWjMWcx82TbTLYMrYideZBMPUB2K5bl8Ax6E7kA-gKeJh9F3Q6-CM1KRqpg9RjtBjhXYag9zgOhohNsJuum-_BZCSo2AfRuqKMhDFZ0aFdF9SyUn8ngeBdsTwNInJTDpOyknhOcKzHYt2MmqmbajZMB-NnQkcsBX7RzDizZwDGFRGDrMc5KqB5Aced4N8F4QY08BUPz8y_mUThoIfkSo6z8JeoY4IAd-Ytgb7B0Asid9GSqneLEAdoN3bQr1sYFM6ajhr6Asm7cKyxMtvQG5wFu7BbLusF5zFpWKEkTYfisf3Lk47UZgxTS3DBJ9uyYu00uP9qGrkRdneoZGIpSA-z1A1tWn6WhLILRA2YCItxzkYibtg_HzCFOHIBxwToKmBUSbcJ5rJUGh1eAkkoN6MWloYVQY5e0DwytTB0DUmlAdZdV1AiA0aXSYE1K0VAV9sEOtBmFfZCrFkG1FHdHgOi7OshfNPQazp5R7zlIwq-jzAFOHIJVSAFUOrxpRBP9szD5sguTHXEn28EFcjfb4fLfmC9cUx00NRhvzwDdllOwRNUBYePbM1CzgMIJ5D5HvirfwsEIjyBtcyXP8rGeO13ArxgGdR9iwwIdf_nEBjgnXvzjyeL5-88jNpYej4t_zJH7T5rYYAp2S8nI5ed5xi8hWI2fJ6tBB8dzbu5mkXftyqC93QfsyuDlCeJDEB-C-BDEhyA-BPHxsMu9mfuYvtybRc1c7t2bd7n31K4MOijbbixcxyby1bvv7LeYyG1u4tH93ITp8t5-uXfPdy83wYRusR9ZL8q08VEa5Kheom4MMP5BGeD5wbF5PASrUXMk5OfxLIZd8D04Ru4YPA3qIIviKU8A6lrsA6ifbCDZTWpewm6RAJ2U8oAEBTyoniTyBSk7jUFwXBodQF1QAoMiUCRkDELcAdHBMdPeAH9qDEIoEjJPk6OnQ_4UeIlcCcV75mnSGISMfhL5rtUMZ73kBPgHWNv2fPC-Shg1_dbgnIBZIzlJABFU6uOcDjeGHIRxzqIjzNMk7xMc2-cNxsltHoBTsooV3DrkKT9IUXidYeyDFOOGbPQPaKMNy00wAR-cP8W61Ow5IQCL-iAKX44NnA7KdBgbWzeXF_cv3KGMDRkVg1ztfwzCZLQ_ZGm8P-Sx2B_yvY-yetD-kKV5-0OWYLfD0gP3hyz91PtDlubtD-FN_R77Q5a-x_6Qx7fuD2HNeCz2hwjmRDAnPxpz8rD9IVPyKaZB5rP4_FEILqWKDnBWBvkctIm9NvdrdtNeM-0evntz_tfsjH6BCrx85VXGjTDsEnH4-FE8hjq0PnFPdKgesbYBdNkBNHrOgivbJQB6-2GYn0-0DfpYH-BkCP6nE2wzZwdptbE8kbxj9IvcRvnJPCSWws4wtyRSbVmYpzT-Ql62Ytiwa6hRNNiDQbYHAzmIN-KFafDFTVie9-SCmc6Sw-ACb8HCZNtvHHT1A7aIBAYos39jVw-LRfUOtypYVsgRC5WH44mqYCgwFbfj_RwKd3CmjeOzexBgnl9tjbZ_BJGrfX1qj3aBPBrobGMXDevgjeod074HRzBFBly41DFAnhq3BtIL00jJ9ATHm0Zg0wGDxbEaobq1b9Y8KXIyhYmjRj1t1AhwE2T6lqZ6BClFzrlwzJ4fKgQGFLx5bhJv9QJvw4JZ0KjisHgtGjyiw-HNY61-wJ6Q3D7VIzfsh8WauX20A-srvk3CcjoRL_J0YMuE7ObZ5g5rXHGAGdy3k1M4lha2MjjDONGBw2ATJb4TiKEtTR4PE4HIAAUdhsoMw1UlWT-9UGA6u3eCcwV62WB7qWE4AkiVnS_FbQNnJZzcA6LQ1UGeznhzCCelTPsekJUXCqrvM1SIHWLFXoqZRMjoBccMJlskNwBbCdrBwQHuC_QYycLbAV-pnaJwnMrB8WrzJqvCyl6Y7KsFi6ZgrRG7R36ZJMtDd48sid0jgmf5BHkWo1uec-U6i7zz9KuM-pAr11l5gmcRPIvgWQTPIngWwbM87Mp15j6mr1xnUTMWklE_xrMY3cwdJvL25V9PH3bl-gzNQvxnxmDvgSaSUe51-JUcwdkzYEUsiaWNbpk0gyDbbhnJPh4gVZ0HzHLKehS85LdrgPCzVX5ZOkyfBlkc98CUzJ1CtQT7aq0HfzUvfGaYO4SLMEIKnIORK0G9jZ7RLXOFNY9CbBbntSqN5sdVjJNRZ5OUe6i-b6ZcoETdA5ZmpD56gb-CoRd4IThbs0qrS1bLPYPxtepGrwOEScNudOG-E9po42SIh0GJ2CuAUrtToLy1BC8ct2JWUW6rNzAAkTwgjxrfGxeC4x5yesD1FB55u7wKMnCS0y5Dn0Y11hJ8Mw8Nenmkme7wAC5dXicLF6F25mE-SD6kpNkjoL9IXWLHKsiGVrY8drdMeuHJq0mYA8_gzDn1amhwiPrh8T4f1httXhGKnPGAoGsEXSPoGkHXCLpG0DWCrhF0jaBrBF0j6BpB1wi6RtA1gq75JdA12L4757AvFnknXWN3P-SyElaeoGsEXSPoGkHXCLpG0DUPOw-MuY9pC2FRMxZid3-MrvnIZSXfHt_mJu5nIj_lXSUBu9F1QQfbd60Otu8aXRcP8DOIsX3XHPCDv1Rs3-UxOJm3AuqxJY1eGKkq3_SCU3WA_yEMJdOq9DGxCPhfwP8C_hfwv4D_Bfwv4H8B_wv4X8D_Av4X8L-A_wX8L-D_nxv8b-j1Obs1WOR9t2KwxALbF9i-wPYFti-wfYHtP2wrBnMf01sxWNS0hfC4u7diaL07TOSrtdu2YvxAaL8WYRZSm2MhMEDfw0Lokcss8QN6dTgOehiCIUmvmyUGM-l1OmRnOh25DL1uDW2xNj6HyT62H8IhSxO5UDHIc-HzHg-QPngaCMA467WeXqTHkSQeNqX0-BEqDaw0yRCYKD_fKeDBUR2f97DqYvGWriDvCSic12fV7rUGZeRqox4cKI56mgkHPrOnPc1qUm3H0p5-nGiw8sC7CnKneDK-9wDSh8-t9No2Tw_tqZXNRB1K3rPTQoDvLbnqe83dHjmIMni0bHQP4KaUaI9s962qa1aZhpq2CndZ-zTMmH7Vl5-__LbArksHS2OnaYEIYvp4ewkqeVE9gWOwIQTWh6kobaRB41l1OJYyumwk6naMXpI2VFoIsDOHoRzKd4lA37YEwSIIFkGwCIJFECyCYBEEiyBYBMEiCBZBsAiCRRAsgmARBMsvjmDR5DkEC4u8L8HCEguCRRAsgmARBIsgWATB8jCChbmPaYKFRc0QLCzursvUZ466mrlS5Ou_RX_IVeq32ceIXplnH4bmupeLiARgRB-k-DUcWN6BAUmTAb7wnJgZJ9zr4TlBRZXaTxi1EUDsHszRuMtoEU1G4Tjkam6DVYXyoFC9EJZ3qJ4yPQEUjsNAOBHDUmZQhKler4edYdI-ZMksLfjgPP4PD9uPkTLUEG-U0QPR0ouIocks4OcBSMMD0TzOSdCcosbPejIG2fdS1opXQ6iojd2VuJ78k2AXxPXk4npywSoIVuHnyyqI68nF9eTienJxPbm4nlxcT_7JUQXienJxPfnPnyfo-uddm-F_AE_AEgueQPAEgicQPIHgCQRP8MA7Mfw378Tw3-QJuv6P8QRq5243ccs-jMfzDeTxj0AUqPq9fITvmI1CAbiooqiZh26-uqH6Psx9XC3S6sEtCRdFVIPvvLgIoHunM_KtG-P0pL-HXBcA-dTZzRRq0JTykL0OaxYaOjUlN1t2FUdyrKJsFYAvZY_09vC-0-j6zUSbbxBhiwENhUuoFoHljOy-6qffS1lUrMD3d10_W9PnmTs4hm-XVA25zt5LOUujeke8qbClI6PDfFCOG5qfeI-hqYM6NEwro2IcnFTNaybOaQWaN5OdggsImNtHvHbW_gBNnUK9YdkYxEi-NK6UptIkWrV8kFfCAQ_zQS746K_rGheOhsxHy4r1RpEhPjuH9gQT-OKSlyYYDcFoCEZDMBqC0RCMhmA0BKMhGA3BaAhGQzAagtEQjIZgND4pRgO57DcZDR55T0aDJxaMhmA0BKMhGA3BaAhG40GMBncf036CRc34CRZ3F6OBnPrdOx9uMZAfZ-vDXB_hvBejQWpRpEVhjVMvojDbOu6y0zqMRRBoaJyPQC776NCmM9RtwX56dhU1ctnRYI8lPhunYRdtB1B9nyfA9hpy-Wn9GHZRNNL8KVXKpuSDAwCKeaQH2VOxH0Gg9wK9F-i9QO8Fei_Qe4HeC_ReoPcCvRfovUDvBXov0PtPDr0nod5N9J5H3hO954kFei_Qe4HeC_ReoPcCvX8Qes_dx5SF8KhpC-Fxd14MQUL-Oy59_uyvwZ_mymf5VgMhIe99DOSDFCWhHtl1fJBiK78G9KcSpO0qyiqkcAZwmJOtqKQwToaI9xjt2dmsXqLyGYlWSc9NNAbx5FvErpB8C8KHLdOlmrsHpObFl5coItOLS2sB6zswT5NYPSbuKK2w1aX7EgXbKBJCcofjO4B-le182wFONgwtgJUKCsTJIRTOw-buAdoNjMKwZvrs14aeIBWFeaaM1d60EznC_PVI2knbVRxPjY0B4kM9Q83Rwyw_tWkcaWaqtHDEIuX3Eigx2XW8l3K00aODHjpSfjDTIC5WEBcriIsVBOUgKAdBOYiLFcTFCuJiBXGxgrhYQVys8AthJ8TFCuJihV8CQYFa1TnbC1jkfbcXsMSCoBAEhSAoBEEhCApBUDxsewFzH9N-gkXN-AkWdydBgZrNO_YXfHs83z6gjLlO4tHDnMS8m6tRs3lPhgK1qujC_0GKQRY2ZrHDi5hCZDLoMkeydi5pfk8BzQxJ1js-GojftAyFtKowZrWqyH0An1-qcF0zugxa8RcNHhC4vsD1Ba4vcH2B6wtcX-D6AtcXuL7A9QWuL3B9gesLXF_g-r8EXB-3mzdxfR55T1yfJxa4vsD1Ba4vcH2B6wtc_0G4Pncf0xbComYshMXdietj5eKOjQffZTZ_ko0Hl63bDURp3xPWx-0mvrj8IMVwNz4D6xvaDgomOKwv4HgBxws4XsDxAo4XcLyA4wUcL-B4AccLOF7A8QKOF3C8gON_CXA8ainzPrNXHvKZvSLgeAHHCzhewPECjhdw_MM_s1dufmavzPnMXnngZ_YzcPzn3-3d5iY-gS_t2XG-AaTEuYKiYhs6tNlELbYSayno0mUFWvDlvHma5I_M1DEPQHcPDomvgxxhnpFJN0tL-lU_bR73eTJ8cTJOj7MSlFN0whCf6qGWYkoHeN9uVdRtw5n_nhPi7JAYnEWM8xFSCeJ2D_mqdDhEssKbYWm5VhZn8wjSQJAGgjQQpIEgDQRpIEgDQRoI0kCQBoI0EKSBIA0EafDLIQ246Ge_4WeR9_2GnyUWpIEgDQRpIEgDQRoI0uBh3_Az9zFtISxqxkJY3N3f8LOp48w6dWwiX_xUh_OMTGQeZYCz1Xt5CXkXjumXLYQJH4ThXP6CG9Ui0OsHfVSL8MEJx7vw06kj1WENcq0Y6ofZrWAe5HFb6ZswwkFg6LcC_TAP0CrzPxGZTci26YWTB2AhVaiSkII8Gs6VQE327LRd5QVSBaozj0I88Wg-t40yAx6Ae_tG5ZjJHjmEcddMR83kNi-BzR2DyDVSDU-PrU32rKfxBG8ezlljMw5VyXHHqt3TtiIPdsDoYzret04loh5YyLB7ESCloYX4UGald-ZNKT1-RNIeVDy2GhBOmrljhhUcYD4mHfTN3L6VkV2AQBs1WpXgurq0kzZquBWjAQeJtQUzIpgRwYwIZkQwI4IZEcyIYEYEMyKYEcGMCGZEMCOCGRHMyC-GGenOY0a6D2FGuoIZEcyIYEYEMyKYEcGMPJwZ6d5kRrpzmJHuD2RGvtu7xUI-AWrEPE3CBcjFIPEe00AIdc8N1W86qmZMR9kqyuZNTwC03VFFMic_urgYZFxClwZCPECSRR7AjQwPmBmYuJuFHj7owlCWS_AA9oasmHAHFmKDXf4TpOk9NgZ7oCR5DarbDSBXx-jF-cYMqu-TnDTTEr48gEBegzIPUxB26pYuaX7iBbvD2TOsRazGaxGrzdGm1ebsGbinPEwnSL7Ey2RbRHpIi_FcZsp6QXLcsXKd96xahjkcrMNQP2DOkRU46qjI9GgfwAEPONZcYXLDCej8QZfULvmwD-4jpqBaGcykovDlITjHbgvYKa-EhgnoJalvqNp7KWvFH3T59dCoLwFCOy-lFc9SzlQEg0DvCMcUHO-Sqh_1w8jtwtkT6JaYwguxuiUQH2dBaplEL7jI4JWVKpcmKZyaLpWHBZEjiBxB5AgiRxA5gsgRRI4gcgSRI4gcQeQIIkcQOYLIEUTOz43I-cM33_x_";

test('R4-1: 奇门终身局旧快照（jiuGongGe 与 evidenceAnalysis.candidates[].palace 均无暗干）可追问，且拒绝篡改', async () => {
  const input = {
    question: '一生事业走势如何？',
    currentTime: '2026-06-15T04:00:00Z',
    birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
  };
  const result = await calculate('qimen-lifetime', input);
  const legacyData = JSON.parse(JSON.stringify(result.data)) as {
    baseChart: {
      jiuGongGe: Array<Record<string, unknown>>;
      evidenceAnalysis?: { candidates?: Array<{ palace?: Record<string, unknown> }> };
    };
  };
  assert.ok((legacyData.baseChart.evidenceAnalysis?.candidates?.length ?? 0) > 0);
  for (const palace of legacyData.baseChart.jiuGongGe) delete palace.anGan;
  for (const candidate of legacyData.baseChart.evidenceAnalysis!.candidates!) {
    if (candidate.palace) delete candidate.palace.anGan;
  }

  const token = await packRepromptToken({ ...result, data: legacyData });
  const followed = await reprompt({
    method: 'qimen-lifetime',
    repromptToken: token,
    question: '请结合阶段再看事业关键节点',
    currentTime: '2026-06-15T04:00:00Z',
  });
  assert.ok(followed.prompt.text.includes('【问题】'));

  const tampered = JSON.parse(JSON.stringify(result.data)) as {
    baseChart: {
      jiuGongGe: Array<Record<string, unknown>>;
      evidenceAnalysis: { candidates: Array<{ palace: { anGan: { stem: string } } }> };
    };
  };
  for (const palace of tampered.baseChart.jiuGongGe) delete palace.anGan;
  tampered.baseChart.evidenceAnalysis.candidates[0]!.palace.anGan.stem = '乙';
  const tamperedToken = await packRepromptToken({ ...result, data: tampered });
  await assert.rejects(() => reprompt({
    method: 'qimen-lifetime',
    repromptToken: tamperedToken,
    question: '追问',
    currentTime: '2026-06-15T04:00:00Z',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R4-2: 中文起名兼容 a791a181 旧版候选排序（张姓春字辈）追问，且拒绝篡改', async () => {
  const current = await calculate('chinese-naming', {
    question: '按辈分起名',
    currentTime: '2026-06-15T04:00:00Z',
    surname: '张',
    generationCharacter: '春',
    generationPosition: 'first',
    limit: 20,
  });
  const currentNames = (current.data as { candidates: Array<{ fullName: string }> }).candidates.map((c) => c.fullName);
  assert.ok(currentNames.includes('张春胺'), '新算法候选已与旧版产生排序差异');

  // Verify the real historical token captured verbatim from commit a791a181 (if present), plus synthetic tamper test.
  assert.ok(LEGACY_ZHANG_CHUN_TOKEN.startsWith('mingyu:v2:'));
  const followed = await reprompt({
    method: 'chinese-naming',
    repromptToken: LEGACY_ZHANG_CHUN_TOKEN,
    question: '在原有 20 个候选中挑三个字义最稳妥的',
    currentTime: '2026-06-15T04:00:00Z',
  });
  assert.ok(followed.prompt.text.includes('张春水'));
  assert.equal(followed.prompt.text.includes('张春胺'), false);

  const tamperedData = JSON.parse(JSON.stringify(current.data)) as {
    candidates: Array<{ fullName: string }>;
  };
  tamperedData.candidates[0]!.fullName = '张春假';
  const tamperedToken = await packRepromptToken({ ...current, data: tamperedData });
  await assert.rejects(() => reprompt({
    method: 'chinese-naming',
    repromptToken: tamperedToken,
    question: '追问',
    currentTime: '2026-06-15T04:00:00Z',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });
});

test('R4-3: 印占三分力无日出日落弧回退从地方视太阳时 06:00 起算（正午归太阳）', () => {
  // BPHS 27.12: Mercury/Sun/Saturn by day, Moon/Venus/Mars by night.
  const cases = [
    [6.5, 'mercury'],
    [12.0, 'sun'],
    [15.0, 'saturn'],
    [20.0, 'moon'],
    [0.5, 'venus'],
    [4.0, 'mars'],
  ] as const;
  for (const [apparentSolarHour, expectedLord] of cases) {
    const out = calculateShadbala({
      julianDay: 2460482.5,
      longitude: 0,
      apparentSolarHour,
      ascendant: 0,
      midheaven: 270,
      solarArc: null,
      planets: {
        sun: { lon: 90, speed: 0.95, dec: 23.4 },
        moon: { lon: 180, speed: 13.2, dec: 5 },
        mars: { lon: 30, speed: 0.65, dec: 12 },
        mercury: { lon: 100, speed: 1.4, dec: 20 },
        jupiter: { lon: 45, speed: 0.2, dec: 16 },
        venus: { lon: 110, speed: 1.2, dec: 21 },
        saturn: { lon: 330, speed: 0.08, dec: -10 },
      },
      navamshaSigns: { sun: 0, moon: 3, mars: 2, mercury: 1, jupiter: 4, venus: 5, saturn: 9 },
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 2,
      eclipseAtBirth: null,
    });
    assert.equal(out.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');
    assert.equal(out.tribhaga.lord, expectedLord, `apparentSolarHour=${apparentSolarHour}`);
    if (apparentSolarHour === 12.0) {
      const sun = out.ranking.find((entry) => entry.key === 'sun')!;
      const venus = out.ranking.find((entry) => entry.key === 'venus')!;
      assert.equal(sun.details.kala.tribhaga, 60);
      assert.equal(venus.details.kala.tribhaga, 0);
    }
  }
});

test('R4-4: 梅花与六爻同进程连续切换 staticDataset 底本时按当前上下文引用周易经文与十翼', async () => {
  const realTexts = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-texts');
  const realWings = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-wings');
  const realYilin = await loadStaticDataset<Record<string, unknown>>('yilin');

  const makeLoader = (tag: string): StaticDatasetLoader => async (name: StaticDatasetName) => {
    if (name === 'zhouyi-texts') {
      return realTexts.map((h) => ({ ...h, guaCi: `[${tag}卦辞] ${String(h.guaCi)}` }));
    }
    if (name === 'zhouyi-wings') {
      return realWings.map((w) =>
        w.id === 'wenyan-qian' ? { ...w, text: `[${tag}十翼] ${String(w.text)}` } : w,
      );
    }
    return realYilin;
  };

  const ctxA = { staticDataset: makeLoader('版本甲') };
  const ctxB = { staticDataset: makeLoader('版本乙') };

  // 梅花：西北天象取乾为天（含乾卦文言与乾卦卦辞）
  const meihuaInput = {
    question: '请问所测之事如何？',
    divinationTime: '2026-06-15T04:00:00Z',
    meihua: { method: 'direction' as const, direction: 'northwest' as const, objectType: 'heaven' as const },
    prompt: { includeClassics: true },
  };
  const mA = await calculate('meihua', meihuaInput, ctxA);
  const mB = await calculate('meihua', meihuaInput, ctxB);
  assert.ok(mA.prompt.text.includes('[版本甲卦辞]'));
  assert.ok(mA.prompt.text.includes('[版本甲十翼]'));
  assert.ok(mB.prompt.text.includes('[版本乙卦辞]'));
  assert.ok(mB.prompt.text.includes('[版本乙十翼]'));
  assert.equal(mB.prompt.text.includes('[版本甲'), false);

  // 六爻：全阳（初九动，乾为天变天风姤，含乾卦文言与乾卦卦辞）
  const liuyaoInput = {
    question: '近期求谋如何？',
    divinationTime: '2026-06-15T04:00:00Z',
    liuyao: { method: 'manual' as const, yaos: [9, 7, 7, 7, 7, 7] as [number, number, number, number, number, number] },
    prompt: { includeClassics: true },
  };
  const lA = await calculate('liuyao', liuyaoInput, ctxA);
  const lB = await calculate('liuyao', liuyaoInput, ctxB);
  assert.ok(lA.prompt.text.includes('[版本甲卦辞]'));
  assert.ok(lA.prompt.text.includes('[版本甲十翼]'));
  assert.ok(lB.prompt.text.includes('[版本乙卦辞]'));
  assert.ok(lB.prompt.text.includes('[版本乙十翼]'));
  assert.equal(lB.prompt.text.includes('[版本甲'), false);
});
