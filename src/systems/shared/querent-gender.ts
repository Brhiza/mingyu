/** 只采明确自称。“我男朋友”“我女儿”“那个男生”均不是自述性别。 */
export function declaredQuerentGender(question: string) {
  const male = /(?:我是|本人(?:是)?)\s*男(?!友|朋友|孩的|孩他)|(?:^|[\s，,。；;])我男(?=$|[\s，,。；;])|男占|丈夫问/u.test(question);
  const female = /(?:我是|本人(?:是)?)\s*女(?!友|朋友|儿|孩的|孩她)|(?:^|[\s，,。；;])我女(?=$|[\s，,。；;])|女占|妻子问/u.test(question);
  return male === female ? undefined : (male ? '男' : '女');
}

/** 明确代问时，求测人的资料不能当作被问者的资料。 */
export function isProxyDivination(question: string) {
  return /代(?:问|占)|(?:帮|替|给)(?:我|我的)?(?:姐姐|妹妹|哥哥|弟弟|父亲|母亲|父母|孩子|儿子|女儿|朋友|伴侣|家人|同事|别人|他|她|男友|女友|男朋友|女朋友|丈夫|妻子|老公|老婆)(?:问|占|求测)/u.test(question);
}
