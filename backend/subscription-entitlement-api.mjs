const unauthorized=()=>Object.assign(new Error("Authentication required."),{code:"unauthorized"});
export function createSubscriptionEntitlementApi({store}={}){
 if(!store||typeof store.listOwnEntitlements!=="function"||typeof store.hasActiveFeature!=="function")throw new TypeError("Subscription entitlement store is required.");
 return Object.freeze({
  async listMine({auth}={}){
   const userId=auth?.userId;if(typeof userId!=="string"||!userId.trim())throw unauthorized();
   const entitlements=await store.listOwnEntitlements({userId});
   const [build,designSlide]=await Promise.all([
    store.hasActiveFeature({userId,featureKey:"build"}),
    store.hasActiveFeature({userId,featureKey:"design_slide"})
   ]);
   return Object.freeze({entitlements,features:Object.freeze({build:build===true,designSlide:designSlide===true,trainAi:true})});
  },
  async requireFeature({auth,featureKey}={}){
   const userId=auth?.userId;if(typeof userId!=="string"||!userId.trim())throw unauthorized();
   if(!["build","design_slide"].includes(featureKey))return false;
   try{return await store.hasActiveFeature({userId,featureKey})===true;}catch{return false;}
  }
 });
}
